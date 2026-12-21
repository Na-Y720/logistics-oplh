create table if not exists public.complaint_match_history(
 owner_id uuid not null references auth.users(id) on delete cascade,
 event_key text not null check(event_key ~ '^[0-9a-f]{64}$'),
 report_date date not null, month_ym text not null,
 order_id text not null, sku text not null, department text not null, reporter text not null,
 status text not null, slips jsonb not null default '[]'::jsonb,
 workers jsonb not null default '[]'::jsonb,
 updated_at timestamptz not null default now(),
 primary key(owner_id,event_key)
);
create index if not exists complaint_match_history_month on public.complaint_match_history(owner_id,month_ym,report_date);
alter table public.complaint_match_history enable row level security;
create policy complaint_match_history_read on public.complaint_match_history for select to authenticated using(owner_id=(select auth.uid()));
create policy complaint_match_history_insert on public.complaint_match_history for insert to authenticated with check(owner_id=(select auth.uid()));
create policy complaint_match_history_update on public.complaint_match_history for update to authenticated using(owner_id=(select auth.uid())) with check(owner_id=(select auth.uid()));
grant select,insert,update on public.complaint_match_history to authenticated;