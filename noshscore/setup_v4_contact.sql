-- NoshScore: contact messages from visitors, and self-service account deletion.
create table if not exists public.contact_messages (
  id bigint generated always as identity primary key,
  topic text not null check (topic in ('general','account','privacy','review','listing','press','other')),
  name text check (name is null or char_length(name) <= 80),
  email text not null check (char_length(email) between 3 and 200 and email like '%_@_%'),
  message text not null check (char_length(message) between 5 and 4000),
  user_id uuid default auth.uid() references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);
alter table public.contact_messages enable row level security;
drop policy if exists "contact: anyone can send" on public.contact_messages;
drop policy if exists "contact: admins read" on public.contact_messages;
drop policy if exists "contact: admins delete" on public.contact_messages;
create policy "contact: anyone can send" on public.contact_messages for insert to anon, authenticated
  with check (user_id is null or user_id = auth.uid());
create policy "contact: admins read" on public.contact_messages for select to authenticated using (public.is_admin());
create policy "contact: admins delete" on public.contact_messages for delete to authenticated using (public.is_admin());
revoke all on public.contact_messages from anon, authenticated;
grant insert on public.contact_messages to anon, authenticated;
grant select, delete on public.contact_messages to authenticated;

-- Signed-in people can delete their own account. Their profile, reviews, reports and lists go with it (on delete cascade).
create or replace function public.delete_my_account() returns void
language plpgsql security definer set search_path = public, auth as $$
begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;
  delete from auth.users where id = auth.uid();
end $$;
revoke all on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;
