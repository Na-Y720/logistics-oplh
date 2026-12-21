create table if not exists public.complaint_order_slips(
 owner_id uuid not null references auth.users(id) on delete cascade,
 ship_date date not null, ec_order_no text not null, slip_no text not null,
 primary key(owner_id,ship_date,ec_order_no,slip_no)
);
create index if not exists complaint_order_slips_ec on public.complaint_order_slips(owner_id,ec_order_no);
alter table public.complaint_order_slips enable row level security;
create policy complaint_order_slips_read on public.complaint_order_slips for select to authenticated using(owner_id=(select auth.uid()));
create policy complaint_order_slips_insert on public.complaint_order_slips for insert to authenticated with check(owner_id=(select auth.uid()));
create policy complaint_order_slips_delete on public.complaint_order_slips for delete to authenticated using(owner_id=(select auth.uid()));
grant select,insert,delete on public.complaint_order_slips to authenticated;
create or replace function public.complaint_replace_order_slips(p_dates date[],p_rows jsonb)
returns integer language plpgsql security invoker set search_path='' as $$
declare u uuid:=auth.uid(); n integer;
begin
 if u is null or coalesce(cardinality(p_dates),0)=0 or array_position(p_dates,null) is not null or jsonb_typeof(p_rows) is distinct from 'array' or jsonb_array_length(p_rows)=0 then raise exception 'invalid import'; end if;
 if exists(select from jsonb_array_elements(p_rows) x where ((x->>'ship_date')::date=any(p_dates)) is not true or coalesce(x->>'slip_no','')='' or coalesce(x->>'ec_order_no','')='') then raise exception 'invalid row'; end if;
 if exists(select from unnest(p_dates) d where not exists(select from jsonb_array_elements(p_rows) x where (x->>'ship_date')::date=d)) then raise exception 'empty date'; end if;
 perform pg_advisory_xact_lock(hashtextextended('complaint_slips:'||u::text,0));
 delete from public.complaint_order_slips where owner_id=u and ship_date=any(p_dates);
 insert into public.complaint_order_slips(owner_id,ship_date,ec_order_no,slip_no)
 select distinct u,x.ship_date,x.ec_order_no,x.slip_no from jsonb_to_recordset(p_rows) x(ship_date date,ec_order_no text,slip_no text);
 get diagnostics n=row_count;return n;
end $$;
revoke all on function public.complaint_replace_order_slips(date[],jsonb) from public,anon;
grant execute on function public.complaint_replace_order_slips(date[],jsonb) to authenticated;