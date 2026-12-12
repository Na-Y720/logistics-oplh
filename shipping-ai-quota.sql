-- AI calls consume credits even on upstream failure; owner-isolated quota.
begin;
create table if not exists shipping_agent_private.ai_requests (owner_id uuid not null, created_at timestamptz not null default now());
create index if not exists shipping_ai_quota_idx on shipping_agent_private.ai_requests(owner_id,created_at);
revoke all on shipping_agent_private.ai_requests from public,anon,authenticated;
create or replace function shipping_agent_private.claim_ai() returns boolean language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid();
begin
 if u is null then raise exception 'authentication required' using errcode='42501'; end if;
 perform pg_advisory_xact_lock(hashtextextended('shipping_ai:'||u::text,0));
 if (select count(*) from shipping_agent_private.ai_requests where owner_id=u and created_at>now()-interval '24 hours')>=12 then return false; end if;
 insert into shipping_agent_private.ai_requests(owner_id) values(u); return true;
end $$;
revoke all on function shipping_agent_private.claim_ai() from public,anon;
grant execute on function shipping_agent_private.claim_ai() to authenticated;
create or replace function public.shipping_agent_claim_ai() returns boolean language sql security invoker set search_path='' as $$select shipping_agent_private.claim_ai()$$;
revoke all on function public.shipping_agent_claim_ai() from public,anon;
grant execute on function public.shipping_agent_claim_ai() to authenticated;
commit;
