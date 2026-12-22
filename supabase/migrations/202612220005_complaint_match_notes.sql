create table public.complaint_match_notes (
 owner_id uuid not null,
 event_key text not null,
 note text not null default '' check (char_length(note)<=4000),
 updated_at timestamptz not null default now(),
 primary key (owner_id,event_key),
 foreign key (owner_id,event_key) references public.complaint_match_history(owner_id,event_key) on delete cascade
);
alter table public.complaint_match_notes enable row level security;
create policy complaint_notes_read on public.complaint_match_notes for select to authenticated using (owner_id=(select auth.uid()));
create policy complaint_notes_insert on public.complaint_match_notes for insert to authenticated with check (owner_id=(select auth.uid()));
create policy complaint_notes_update on public.complaint_match_notes for update to authenticated using (owner_id=(select auth.uid())) with check (owner_id=(select auth.uid()));
grant select,insert,update on public.complaint_match_notes to authenticated;