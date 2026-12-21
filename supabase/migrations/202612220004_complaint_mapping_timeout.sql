create or replace function public.complaint_replace_order_slips(p_dates date[],p_rows jsonb)
returns integer language plpgsql security invoker set search_path='' set statement_timeout='120s' as $$
declare u uuid:=auth.uid(); n integer; actual_dates date[];
begin
 if u is null or coalesce(cardinality(p_dates),0)=0 or array_position(p_dates,null) is not null or jsonb_typeof(p_rows) is distinct from 'array' or jsonb_array_length(p_rows)=0 then raise exception 'invalid import'; end if;
 if exists(select from jsonb_to_recordset(p_rows) as x(ship_date date,ec_order_no text,slip_no text) where x.ship_date is null or not(x.ship_date=any(p_dates)) or coalesce(x.slip_no,'')='' or coalesce(x.ec_order_no,'')='') then raise exception 'invalid row'; end if;
 select array_agg(distinct x.ship_date order by x.ship_date) into actual_dates from jsonb_to_recordset(p_rows) as x(ship_date date);
 if exists(select from unnest(p_dates) d where not(d=any(actual_dates))) then raise exception 'empty date'; end if;
 perform pg_advisory_xact_lock(hashtextextended('complaint_slips:'||u::text,0));
 delete from public.complaint_order_slips where owner_id=u and ship_date=any(p_dates);
 insert into public.complaint_order_slips(owner_id,ship_date,ec_order_no,slip_no)
 select distinct u,x.ship_date,x.ec_order_no,x.slip_no from jsonb_to_recordset(p_rows) x(ship_date date,ec_order_no text,slip_no text);
 get diagnostics n=row_count;return n;
end $$;