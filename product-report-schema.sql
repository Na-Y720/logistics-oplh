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

alter table public.product_report_history add column variant text not null default '' check(length(variant)<=150);
create table public.product_report_imports (
 id uuid primary key default gen_random_uuid(),
 owner_id uuid not null references auth.users(id),
 filename text not null check(length(filename) between 1 and 255),
 expected_count integer not null check(expected_count between 1 and 100000),
 status text not null default 'staging' check(status in ('staging','active','archived')),
 created_at timestamptz not null default now(),
 activated_at timestamptz
);
create unique index product_report_one_active on public.product_report_imports(status) where status='active';
create table public.product_report_master (
 import_id uuid not null references public.product_report_imports(id) on delete cascade,
 sku text not null check(length(sku) between 1 and 100),
 name text not null check(length(name) between 1 and 300),
 horizontal text not null default '' check(length(horizontal)<=70),
 vertical text not null default '' check(length(vertical)<=70),
 maker text not null default '' check(length(maker)<=150),
 primary key(import_id,sku)
);
alter table public.product_report_imports enable row level security;
alter table public.product_report_master enable row level security;
revoke all on public.product_report_imports,public.product_report_master from public,anon,authenticated;
grant select,insert,update on public.product_report_imports to service_role;
grant select,insert on public.product_report_master to service_role;
create function public.product_report_append(p_id uuid,p_owner uuid,p_rows jsonb)
returns integer language plpgsql security invoker set search_path='' as $$
declare n integer; expected integer; existing integer;
begin
 if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) not between 1 and 500 then raise exception 'invalid batch'; end if;
 select expected_count into expected from public.product_report_imports where id=p_id and owner_id=p_owner and status='staging' for update;
 if not found then raise exception 'invalid import'; end if;
 select count(*) into existing from public.product_report_master where import_id=p_id;
 if existing+jsonb_array_length(p_rows)>expected then raise exception 'count exceeded'; end if;
 insert into public.product_report_master(import_id,sku,name,horizontal,vertical,maker)
 select p_id,r.sku,r.name,coalesce(r.horizontal,''),coalesce(r.vertical,''),coalesce(r.maker,'')
 from jsonb_to_recordset(p_rows) as r(sku text,name text,horizontal text,vertical text,maker text);
 get diagnostics n=row_count;
 return n;
end $$;
create function public.product_report_activate(p_id uuid,p_owner uuid)
returns integer language plpgsql security invoker set search_path='' as $$
declare expected integer; actual integer;
begin
 perform pg_advisory_xact_lock(798156132);
 select expected_count into expected from public.product_report_imports where id=p_id and owner_id=p_owner and status='staging' for update;
 if not found then raise exception 'invalid import'; end if;
 select count(*) into actual from public.product_report_master where import_id=p_id;
 if actual<>expected then raise exception 'count mismatch'; end if;
 update public.product_report_imports set status='archived' where status='active';
 update public.product_report_imports set status='active',activated_at=now() where id=p_id;
 return actual;
end $$;
revoke all on function public.product_report_append(uuid,uuid,jsonb),public.product_report_activate(uuid,uuid) from public,anon,authenticated;
grant execute on function public.product_report_append(uuid,uuid,jsonb),public.product_report_activate(uuid,uuid) to service_role;
commit;
