create table if not exists public.complaint_wms_picking (
 id bigint generated always as identity primary key,
 owner_id uuid not null references auth.users(id) on delete cascade,
 work_date date not null, slip_no text not null, line_no text not null default '', sku text not null,
 worker_code text not null default '', worker_name text not null default '',
 action_count integer not null check(action_count>0), quantity numeric not null
);
create index if not exists complaint_wms_picking_owner_date on public.complaint_wms_picking(owner_id,work_date);
create index if not exists complaint_wms_picking_owner_slip on public.complaint_wms_picking(owner_id,slip_no,sku);
alter table public.complaint_wms_picking enable row level security;
create policy complaint_wms_picking_select on public.complaint_wms_picking for select to authenticated using (owner_id=(select auth.uid()));
create policy complaint_wms_picking_insert on public.complaint_wms_picking for insert to authenticated with check (owner_id=(select auth.uid()));
create policy complaint_wms_picking_delete on public.complaint_wms_picking for delete to authenticated using (owner_id=(select auth.uid()));
grant select,insert,delete on public.complaint_wms_picking to authenticated;
grant usage,select on sequence public.complaint_wms_picking_id_seq to authenticated;
create or replace function public.cost_replace_wms_months(p_imports jsonb)
returns jsonb language plpgsql security invoker set search_path = '' set statement_timeout='120s' as $$
declare u uuid:=auth.uid(); item jsonb; result jsonb:='[]'::jsonb; m text; ds date[];
begin
 if u is null or jsonb_typeof(p_imports) is distinct from 'array' or jsonb_array_length(p_imports)=0 then raise exception 'invalid imports'; end if;
 perform pg_advisory_xact_lock(hashtextextended('cost_csv:'||u::text,0));
 for item in select value from jsonb_array_elements(p_imports) order by value->>'month' loop
   m:=item->>'month';
   if m !~ '^[0-9]{4}-[0-9]{2}$' then raise exception 'invalid month'; end if;
   insert into public.logistics_cost_monthly(owner_id,month_ym,period_start,period_end,status,origin)
   values(u,m,(to_date(m||'-01','YYYY-MM-DD')-interval '1 month'+interval '20 days')::date,(to_date(m||'-01','YYYY-MM-DD')+interval '19 days')::date,'open','app')
   on conflict(owner_id,month_ym) do nothing;
   select array_agg(value::date order by value::date) into ds from jsonb_array_elements_text(item->'dates');
   result:=result||jsonb_build_array(public.cost_replace_csv_dates('wms',m,ds,item->'payload'));
   delete from public.complaint_wms_picking where owner_id=u and work_date=any(ds);
   if item->'payload' ? 'picking_details' then
     if jsonb_typeof(item->'payload'->'picking_details') is distinct from 'array' then raise exception 'invalid picking detail'; end if;
     if exists(select from jsonb_array_elements(item->'payload'->'picking_details') r where ((r->>'work_date')::date=any(ds)) is not true) then raise exception 'picking detail outside scope'; end if;
     insert into public.complaint_wms_picking(owner_id,work_date,slip_no,line_no,sku,worker_code,worker_name,action_count,quantity)
     select u,x.work_date,x.slip_no,x.line_no,x.sku,x.worker_code,x.worker_name,x.action_count,x.quantity
     from jsonb_to_recordset(item->'payload'->'picking_details') as x(work_date date,slip_no text,line_no text,sku text,worker_code text,worker_name text,action_count integer,quantity numeric);
   end if;
 end loop;
 return result;
end $$;
revoke all on function public.cost_replace_wms_months(jsonb) from public,anon;
grant execute on function public.cost_replace_wms_months(jsonb) to authenticated;