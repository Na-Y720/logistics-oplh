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
 end loop;
 return result;
end $$;
revoke all on function public.cost_replace_wms_months(jsonb) from public,anon;
grant execute on function public.cost_replace_wms_months(jsonb) to authenticated;