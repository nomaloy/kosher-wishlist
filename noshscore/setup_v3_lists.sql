-- NoshScore: saved lists that follow a signed-in user across devices.
-- Each person can only see and change their own lists.
create table if not exists public.lists (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 40),
  place_ids text[] not null default '{}' check (cardinality(place_ids) <= 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists lists_user_idx on public.lists(user_id);
alter table public.lists enable row level security;
drop policy if exists "lists: owner reads" on public.lists;
drop policy if exists "lists: owner adds" on public.lists;
drop policy if exists "lists: owner edits" on public.lists;
drop policy if exists "lists: owner deletes" on public.lists;
create policy "lists: owner reads"   on public.lists for select to authenticated using (user_id = auth.uid());
create policy "lists: owner adds"    on public.lists for insert to authenticated with check (user_id = auth.uid());
create policy "lists: owner edits"   on public.lists for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "lists: owner deletes" on public.lists for delete to authenticated using (user_id = auth.uid());
revoke all on public.lists from anon;
grant select, insert, update, delete on public.lists to authenticated;
