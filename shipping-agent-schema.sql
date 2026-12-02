-- Additive only: operational tables are SELECT-only in this feature.
begin;
create schema if not exists shipping_agent_private;
revoke all on schema shipping_agent_private from public, anon;
grant usage on schema shipping_agent_private to authenticated;

create table public.shipping_agent_runs (
 id uuid primary key default gen_random_uuid(), owner_id uuid not null references auth.users(id),
 analysis_date date not null, trigger_kind text not null check(trigger_kind in ('manual','scheduled')),
 created_at timestamptz not null default now(), status text not null check(status in ('ready','failed')),
 snapshot jsonb, error_code text, version text not null default '1.0.0'
);
create index on public.shipping_agent_runs(owner_id,created_at desc);
create unique index shipping_agent_one_daily on public.shipping_agent_runs(owner_id,analysis_date) where trigger_kind='scheduled';
alter table public.shipping_agent_runs enable row level security;
create policy shipping_agent_read_own on public.shipping_agent_runs for select to authenticated using ((select auth.uid())=owner_id);
revoke all on public.shipping_agent_runs from anon,authenticated;
grant select on public.shipping_agent_runs to authenticated;

create table public.shipping_agent_settings (
 owner_id uuid primary key references auth.users(id), enabled boolean not null default true,
 hour_jst integer not null default 7 check(hour_jst between 0 and 23), updated_at timestamptz not null default now()
);
alter table public.shipping_agent_settings enable row level security;
create policy shipping_agent_settings_own on public.shipping_agent_settings for all to authenticated using ((select auth.uid())=owner_id) with check ((select auth.uid())=owner_id);
revoke all on public.shipping_agent_settings from anon,authenticated;
grant select,insert,update on public.shipping_agent_settings to authenticated;

-- Only trusted wrappers/cron may collect a snapshot for an explicit owner.
create function shipping_agent_private.snapshot(p_owner uuid,p_date date) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare result jsonb;
begin
 if p_owner is null or p_date is null then raise exception 'invalid input'; end if;
 with dates as (select (p_date+i)::date d from generate_series(0,13) i),
 future as (
 select d.d as date, f.final_forecast, f.system_forecast, f.manual_adjustment, f.event_type, f.required_people,
 f.updated_at, p.target_oplh, p.safety_buffer_pct,
 (select count(*) from public.logistics_daily_shifts s where s.owner_id=p_owner and s.shift_date=d.d) as shift_rows,
 (select count(*) from public.logistics_daily_shifts s join public.logistics_staff st on st.id=s.staff_id and st.owner_id=p_owner
 where s.owner_id=p_owner and s.shift_date=d.d and (st.retirement_date is null or d.d<=st.retirement_date)
 and case when st.employment_type='派遣' then s.lock_type='dispatch_work' else s.assignment='work' and s.lock_type<>'paid_leave' end) as people,
 (select count(*) from public.logistics_daily_shifts s join public.logistics_staff st on st.id=s.staff_id and st.owner_id=p_owner
 left join public.logistics_monthly_staffing ms on ms.owner_id=p_owner and ms.staff_id=s.staff_id and ms.plan_month=s.plan_month
 where s.owner_id=p_owner and s.shift_date=d.d and (st.retirement_date is null or d.d<=st.retirement_date)
 and case when st.employment_type='派遣' then s.lock_type='dispatch_work' else s.assignment='work' and s.lock_type<>'paid_leave' end
 and (ms.start_time is null or ms.end_time is null or ms.end_time<=ms.start_time or (st.employment_type<>'派遣' and not ms.included))) as invalid_schedules,
 (select sum(greatest(0,extract(epoch from (least(ms.end_time,time '15:30')-greatest(ms.start_time,time '09:00')))/3600-
 case when ms.break_start is not null and ms.break_end is not null then greatest(0,extract(epoch from (least(ms.break_end,ms.end_time,time '15:30')-greatest(ms.break_start,ms.start_time,time '09:00')))/3600) else 0 end))
 from public.logistics_daily_shifts s join public.logistics_staff st on st.id=s.staff_id and st.owner_id=p_owner
 join public.logistics_monthly_staffing ms on ms.owner_id=p_owner and ms.staff_id=s.staff_id and ms.plan_month=s.plan_month
 where s.owner_id=p_owner and s.shift_date=d.d and (st.retirement_date is null or d.d<=st.retirement_date)
 and ms.start_time is not null and ms.end_time>ms.start_time
 and case when st.employment_type='派遣' then s.lock_type='dispatch_work' else s.assignment='work' and s.lock_type<>'paid_leave' and ms.included end) as secured_hours
 from dates d left join public.forecast365_daily f on f.owner_id=p_owner and f.forecast_date=d.d
 left join public.logistics_monthly_plans p on p.owner_id=p_owner and p.plan_month=((date_trunc('month',d.d)+case when extract(day from d.d)>=21 then interval '1 month' else interval '0' end))::date
 ),
 months as (select to_char(((date_trunc('month',p_date)+case when extract(day from p_date)>=21 then interval '1 month' else interval '0' end)-i*interval '1 month'),'YYYY-MM') ym from generate_series(0,2) i),
 monthly as (
 select m.ym,c.status,c.origin,c.oplh_legacy,c.complaint_count,c.timee_picking_hours,c.timee_packing_hours,
 (to_date(m.ym||'-01','YYYY-MM-DD')-interval '1 month'+interval '20 days')::date as period_start,
 (to_date(m.ym||'-01','YYYY-MM-DD')+19)::date as period_end,
 (select sum(adopted_count) from public.logistics_shipping_monthly where owner_id=p_owner and month_ym=m.ym) as shipments,
 (select sum(work_minutes)/60 from public.oplh_timedesigner_daily where owner_id=p_owner
 and to_char((date_trunc('month',work_date)+case when extract(day from work_date)>=21 then interval '1 month' else interval '0' end),'YYYY-MM')=m.ym
 and activity_key in ('picking','pass_sort','total_picking','shipping_check','hand_pack','auto_pack')) as td_hours,
 (select sum(picking_minutes+total_picking_minutes+pass_sort_minutes+hand_pack_minutes+auto_pack_minutes)/60.0 from public.logistics_work_time where owner_id=p_owner and to_char((date_trunc('month',work_date)+case when extract(day from work_date)>=21 then interval '1 month' else interval '0' end),'YYYY-MM')=m.ym) as pt_hours
 from months m left join public.logistics_cost_monthly c on c.owner_id=p_owner and c.month_ym=m.ym
 ),
 activities as (
 select to_char((date_trunc('month',work_date)+case when extract(day from work_date)>=21 then interval '1 month' else interval '0' end),'YYYY-MM') as month,activity_key,
 sum(action_count) as actions,sum(quantity) as quantity,count(distinct work_date) as days,
 count(*) filter(where worker_key like 'BI_SUPPLEMENT:%') as monthly_supplements
 from public.oplh_wms_daily w where owner_id=p_owner and work_date between p_date-90 and p_date-1
 and (worker_key not like 'BI_SUPPLEMENT:%' or not exists(select 1 from public.oplh_wms_daily x where x.owner_id=p_owner and x.activity_key=w.activity_key and x.worker_code=w.worker_code and (date_trunc('month',x.work_date)+case when extract(day from x.work_date)>=21 then interval '1 month' else interval '0' end)=(date_trunc('month',w.work_date)+case when extract(day from w.work_date)>=21 then interval '1 month' else interval '0' end) and x.worker_key not like 'BI_SUPPLEMENT:%'))
 group by 1,2
 ), times as (
 select to_char((date_trunc('month',work_date)+case when extract(day from work_date)>=21 then interval '1 month' else interval '0' end),'YYYY-MM') as month,activity_key,
 sum(work_minutes)/60 as hours,count(distinct work_date) as days,
 count(*) filter(where source_department='物流部個人補完') as supplement_rows
 from public.oplh_timedesigner_daily where owner_id=p_owner and work_date between p_date-90 and p_date-1 and source_department is distinct from '物流部個人補完' group by 1,2
 )
 select jsonb_build_object('version','1.0.0','as_of',p_date,'captured_at',now(),
 'future',coalesce((select jsonb_agg(to_jsonb(future) order by date) from future),'[]'::jsonb),
 'actuals',coalesce((select jsonb_agg(jsonb_build_object('date',forecast_date,'actual',actual_total,'forecast',final_forecast,'event',event_type,'completed_at',completed_at,'updated_at',updated_at) order by forecast_date) from public.forecast365_daily where owner_id=p_owner and forecast_date between p_date-56 and p_date-1),'[]'::jsonb),
 'months',coalesce((select jsonb_agg(to_jsonb(monthly) order by ym) from monthly),'[]'::jsonb),
 'activities',coalesce((select jsonb_agg(to_jsonb(activities) order by month,activity_key) from activities),'[]'::jsonb),
 'times',coalesce((select jsonb_agg(to_jsonb(times) order by month,activity_key) from times),'[]'::jsonb),
 'freshness',jsonb_build_array(
 jsonb_build_object('source','出荷実績','table','forecast365_daily','latest',(select max(forecast_date) from public.forecast365_daily where owner_id=p_owner and actual_total is not null and forecast_date<p_date)),
 jsonb_build_object('source','WMS','table','oplh_wms_daily','latest',(select max(work_date) from public.oplh_wms_daily where owner_id=p_owner and work_date<p_date)),
 jsonb_build_object('source','TimeDesigner','table','oplh_timedesigner_daily','latest',(select max(work_date) from public.oplh_timedesigner_daily where owner_id=p_owner and work_date<p_date)),
 jsonb_build_object('source','PT作業時間','table','logistics_work_time','latest',(select max(work_date) from public.logistics_work_time where owner_id=p_owner and work_date<p_date)))) into result;
 return result;
end $$;
revoke all on function shipping_agent_private.snapshot(uuid,date) from public,anon,authenticated;

create function shipping_agent_private.run(p_date date) returns public.shipping_agent_runs
language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid(); r public.shipping_agent_runs;
begin
 if uid is null then raise exception 'authentication required' using errcode='42501'; end if;
 if p_date is null or p_date>(now() at time zone 'Asia/Tokyo')::date or p_date<(now() at time zone 'Asia/Tokyo')::date-366 then raise exception 'invalid analysis date'; end if;
 perform pg_advisory_xact_lock(hashtextextended(uid::text,0));
 if (select count(*) from public.shipping_agent_runs where owner_id=uid and created_at>now()-interval '1 hour' and trigger_kind='manual')>=12 then raise exception '実行回数の上限です。1時間に12回まで実行できます。'; end if;
 insert into public.shipping_agent_runs(owner_id,analysis_date,trigger_kind,status,snapshot)
 values(uid,p_date,'manual','ready',shipping_agent_private.snapshot(uid,p_date)) returning * into r;
 return r;
end $$;
revoke all on function shipping_agent_private.run(date) from public,anon;
grant execute on function shipping_agent_private.run(date) to authenticated;
create function public.shipping_agent_run(p_date date) returns public.shipping_agent_runs language sql security invoker set search_path='' as $$ select shipping_agent_private.run(p_date) $$;
revoke all on function public.shipping_agent_run(date) from public,anon;
grant execute on function public.shipping_agent_run(date) to authenticated;

create function shipping_agent_private.tick() returns integer language plpgsql security invoker set search_path='' as $$
declare s record; d date:=(now() at time zone 'Asia/Tokyo')::date; count_runs integer:=0;
begin
 for s in select owner_id from public.shipping_agent_settings where enabled and hour_jst<=extract(hour from now() at time zone 'Asia/Tokyo') loop
  perform pg_advisory_xact_lock(hashtextextended(s.owner_id::text,0));
  if exists(select 1 from public.shipping_agent_runs where owner_id=s.owner_id and analysis_date=d and trigger_kind='scheduled') then continue; end if;
  begin
   insert into public.shipping_agent_runs(owner_id,analysis_date,trigger_kind,status,snapshot) values(s.owner_id,d,'scheduled','ready',shipping_agent_private.snapshot(s.owner_id,d));
  exception when others then
   insert into public.shipping_agent_runs(owner_id,analysis_date,trigger_kind,status,error_code) values(s.owner_id,d,'scheduled','failed',SQLSTATE);
  end;
  count_runs:=count_runs+1;
 end loop;
 return count_runs;
end $$;
revoke all on function shipping_agent_private.tick() from public,anon,authenticated;
-- Enable daily snapshots for existing forecast owners; no operational row is changed.
insert into public.shipping_agent_settings(owner_id) select distinct owner_id from public.forecast365_daily on conflict do nothing;
create extension if not exists pg_cron;
select cron.schedule('shipping-agent-hourly','5 * * * *','select shipping_agent_private.tick()');
commit;

