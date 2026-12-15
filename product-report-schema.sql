-- New isolated tables; never modify existing logistics data.
begin;
create table public.product_report_members (
 user_id uuid primary key references auth.users(id) on delete cascade,
 created_at timestamptz not null default now()
);
alter table public.product_report_members enable row level security;
revoke all on public.product_report_members from public, anon, authenticated;
grant select on public.product_report_members to service_role;
insert into public.product_report_members(user_id)
 select distinct w.user_id from public.wloc_members w
 where exists (select 1 from public.logistics_staff s where s.owner_id=w.user_id);
create table public.product_report_history (
 id uuid primary key default gen_random_uuid(),
 owner_id uuid not null references auth.users(id),
 sku text not null check(length(sku) between 1 and 100),
 product_name text not null check(length(product_name) between 1 and 300),
 kind text not null check(kind in ('delay','discontinued')),
 reason text not null check(reason in ('unknown','scheduled','ended','none','other')),
 reason_text text not null check(length(reason_text) between 1 and 400),
 report_date date not null,
 status text not null default 'pending' check(status in ('pending','sent','failed','unknown')),
 task_id text,
 detail text,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 check(status <> 'sent' or task_id is not null)
);
alter table public.product_report_history enable row level security;
revoke all on public.product_report_history from public, anon, authenticated;
grant select,insert,update on public.product_report_history to service_role;
create unique index product_report_day_unique on public.product_report_history(kind,sku,report_date) where status in ('pending','sent','unknown');
create unique index product_report_unresolved_unique on public.product_report_history(kind,sku) where status in ('pending','unknown');
create index product_report_history_recent on public.product_report_history(created_at desc);
commit;
