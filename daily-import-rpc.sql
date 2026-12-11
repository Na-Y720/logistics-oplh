-- Test candidate only. Do not apply to production before isolated validation.
-- One call replaces exactly the explicit CSV dates. Invoker RLS remains in force.
create or replace function public.cost_replace_csv_dates(p_source text,p_month text,p_dates date[],p_payload jsonb)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare u uuid:=auth.uid(); batch uuid; inv public.inventory_wms_sources%rowtype; merged jsonb; month_status text;
begin
 if u is null or p_source is null or p_source not in ('wms','timedesigner') or p_month is null or p_month !~ '^[0-9]{4}-[0-9]{2}$' or p_dates is null or cardinality(p_dates)=0 or array_position(p_dates,null) is not null or jsonb_typeof(p_payload) is distinct from 'object' then raise exception 'invalid import'; end if;
 if jsonb_typeof(p_payload->'rows') is distinct from 'array' or jsonb_array_length(p_payload->'rows')=0 then raise exception 'empty rows'; end if;
 if exists(select 1 from unnest(p_dates) x group by x having count(*)>1) then raise exception 'duplicate dates'; end if;
 if exists(select 1 from unnest(p_dates) x where to_char(date_trunc('month',x)+case when extract(day from x)>=21 then interval '1 month' else interval '0' end,'YYYY-MM')<>p_month) then raise exception 'date outside month'; end if;
 if exists(select 1 from jsonb_array_elements(p_payload->'rows') x where ((x->>'work_date')::date=any(p_dates)) is not true) then raise exception 'row outside scope'; end if;
 if exists(select 1 from unnest(p_dates) d where not exists(select 1 from jsonb_array_elements(p_payload->'rows') r where (r->>'work_date')::date=d)) then raise exception 'no mapped rows for date'; end if;
 if exists(select 1 from jsonb_array_elements(p_payload->'rows') x where nullif(x->>'staff_id','') is not null and not exists(select 1 from public.logistics_staff st where st.owner_id=u and st.id=(x->>'staff_id')::uuid)) then raise exception 'invalid staff owner'; end if;
 -- Serialize all new imports for this owner, including monthly imports via this function.
 perform pg_advisory_xact_lock(hashtextextended('cost_csv:'||u::text,0));
 select status into month_status from public.logistics_cost_monthly where owner_id=u and month_ym=p_month for update;
 if not found then raise exception 'month not initialized'; end if;
 if month_status is distinct from 'open' then raise exception 'month locked'; end if;
 insert into public.oplh_import_batches(owner_id,source,source_filename,period_start,period_end,source_rows,aggregate_rows)
 values(u,p_source,p_payload->>'filename',(select min(x) from unnest(p_dates) x),(select max(x) from unnest(p_dates) x),(p_payload->>'source_rows')::integer,jsonb_array_length(p_payload->'rows')) returning id into batch;
 if p_source='timedesigner' then
  delete from public.oplh_timedesigner_daily where owner_id=u and work_date=any(p_dates);
  insert into public.oplh_timedesigner_daily(owner_id,work_date,staff_id,worker_key,employee_no,worker_name,source_department,activity_key,activity_label,event_count,work_minutes,batch_id)
  select u,x.work_date,x.staff_id,x.worker_key,x.employee_no,x.worker_name,x.source_department,x.activity_key,x.activity_label,x.event_count,x.work_minutes,batch from jsonb_to_recordset(p_payload->'rows') as x(work_date date,staff_id uuid,worker_key text,employee_no text,worker_name text,source_department text,activity_key text,activity_label text,event_count integer,work_minutes numeric);
 else
  if jsonb_typeof(p_payload->'timee') is distinct from 'array' or jsonb_typeof(p_payload->'inventory_records') is distinct from 'array' or jsonb_typeof(p_payload->'inventory_headers') is distinct from 'array' then raise exception 'invalid WMS extras'; end if;
  if exists(select 1 from jsonb_array_elements(p_payload->'timee') x where ((x->>'work_date')::date=any(p_dates)) is not true) or exists(select 1 from jsonb_array_elements(p_payload->'inventory_records') x where ((x->>'work_date')::date=any(p_dates)) is not true) then raise exception 'extra row outside scope'; end if;
  select * into inv from public.inventory_wms_sources where owner_id=u and month_ym=p_month for update;
  if found and inv.headers<>(p_payload->'inventory_headers') then raise exception 'inventory CSV columns changed'; end if;
  if found and exists(select 1 from jsonb_array_elements(inv.records) r where (r->>'work_date') is null or (r->>'work_date') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$') then raise exception 'existing inventory date invalid'; end if;
  delete from public.oplh_wms_daily where owner_id=u and work_date=any(p_dates) and worker_key not like 'BI_SUPPLEMENT:%';
  insert into public.oplh_wms_daily(owner_id,work_date,staff_id,worker_key,worker_code,worker_name,activity_key,activity_label,action_count,quantity,batch_id)
  select u,x.work_date,x.staff_id,x.worker_key,x.worker_code,x.worker_name,x.activity_key,x.activity_label,x.action_count,x.quantity,batch from jsonb_to_recordset(p_payload->'rows') as x(work_date date,staff_id uuid,worker_key text,worker_code text,worker_name text,activity_key text,activity_label text,action_count integer,quantity numeric);
  -- Keep monthly supplements unchanged; downstream views suppress them when daily data exists.
  update public.logistics_timee_wms_history set is_active=false where owner_id=u and work_date=any(p_dates);
  insert into public.logistics_timee_wms_history(owner_id,work_date,worker_code,sessions,picking_minutes,action_count,source_filename,is_active,imported_at)
  select u,x.work_date,x.worker_code,x.sessions,x.picking_minutes,x.action_count,p_payload->>'filename',true,now() from jsonb_to_recordset(p_payload->'timee') as x(work_date date,worker_code text,sessions jsonb,picking_minutes integer,action_count integer)
  on conflict(owner_id,work_date,worker_code) do update set sessions=excluded.sessions,picking_minutes=excluded.picking_minutes,action_count=excluded.action_count,source_filename=excluded.source_filename,is_active=true,imported_at=now();
  select coalesce(jsonb_agg(case when value ? 'source_filename' then value else value || jsonb_build_object('source_filename',inv.source_filename) end),'[]'::jsonb) into merged from jsonb_array_elements(coalesce(inv.records,'[]'::jsonb)) where not ((value->>'work_date')::date=any(p_dates));
  merged:=merged||(p_payload->'inventory_records');
  insert into public.inventory_wms_sources(owner_id,month_ym,period_start,period_end,source_filename,headers,records,mapping,source_rows,period_rows,unparsed_rows)
  values(u,p_month,(to_date(p_month||'-01','YYYY-MM-DD')-interval '1 month'+interval '20 days')::date,(to_date(p_month||'-01','YYYY-MM-DD')+19)::date,p_payload->>'filename',p_payload->'inventory_headers',merged,inv.mapping,coalesce((p_payload->>'inventory_source_rows')::integer,(p_payload->>'source_rows')::integer),coalesce((p_payload->>'inventory_period_rows')::integer,(p_payload->>'source_rows')::integer),0)
  on conflict(owner_id,month_ym) do update set source_filename=excluded.source_filename,records=excluded.records,source_rows=excluded.source_rows,period_rows=excluded.period_rows,unparsed_rows=0,imported_at=now();
 end if;
 delete from public.logistics_cost_import_batches where owner_id=u and month_ym=p_month and source=p_source;
 insert into public.logistics_cost_import_batches(owner_id,month_ym,source,source_filename,source_rows,period_start,period_end,metadata)
 values(u,p_month,p_source,p_payload->>'filename',(p_payload->>'source_rows')::integer,(select min(x) from unnest(p_dates) x),(select max(x) from unnest(p_dates) x),coalesce(p_payload->'metadata','{}'::jsonb)||jsonb_build_object('dates',to_jsonb(p_dates),'aggregate_rows',jsonb_array_length(p_payload->'rows'),'scope','csv_dates'));
 return jsonb_build_object('batch_id',batch,'dates',to_jsonb(p_dates),'aggregate_rows',jsonb_array_length(p_payload->'rows'));
end $$;
revoke all on function public.cost_replace_csv_dates(text,text,date[],jsonb) from public,anon;
grant execute on function public.cost_replace_csv_dates(text,text,date[],jsonb) to authenticated;
