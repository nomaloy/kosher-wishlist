-- NoshScore update 2 (Dec 7): email list, featured listings, restaurant owner inquiries.
-- Paste into Supabase > SQL Editor > New query and click Run. Safe to run once.

-- 1. Email list. Anyone can sign up; only admins can read the list.
create table public.subscribers (
  id bigint generated always as identity primary key,
  email text not null unique check (char_length(email) <= 200 and email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  source text check (char_length(source) <= 40),
  created_at timestamptz not null default now()
);

-- 2. Featured listings. Everyone sees the active ones; only admins add, change or remove them.
create table public.featured (
  restaurant_id text primary key check (char_length(restaurant_id) <= 120),
  blurb text check (char_length(blurb) <= 200),
  link text check (char_length(link) <= 300 and (link is null or link ~* '^https://')),
  link_label text check (char_length(link_label) <= 30),
  ends_on date,
  created_at timestamptz not null default now()
);

-- 3. Messages from restaurant owners. Anyone can send one; only admins can read them.
create table public.business_inquiries (
  id bigint generated always as identity primary key,
  restaurant_id text check (char_length(restaurant_id) <= 120),
  restaurant_name text check (char_length(restaurant_name) <= 120),
  contact_name text not null check (char_length(contact_name) between 2 and 80),
  role text check (char_length(role) <= 60),
  email text not null check (char_length(email) <= 200 and email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  phone text check (char_length(phone) <= 40),
  interest text check (char_length(interest) <= 60),
  message text check (char_length(message) <= 1000),
  created_at timestamptz not null default now()
);

alter table public.subscribers        enable row level security;
alter table public.featured           enable row level security;
alter table public.business_inquiries enable row level security;

create policy "anyone can subscribe"      on public.subscribers for insert to anon, authenticated with check (true);
create policy "admins read subscribers"   on public.subscribers for select to authenticated using (public.is_admin());
create policy "admins remove subscribers" on public.subscribers for delete to authenticated using (public.is_admin());

create policy "active featured are public" on public.featured for select using (ends_on is null or ends_on >= current_date);
create policy "admins manage featured"     on public.featured for all to authenticated using (public.is_admin()) with check (public.is_admin());

create policy "anyone can send an inquiry" on public.business_inquiries for insert to anon, authenticated with check (true);
create policy "admins read inquiries"      on public.business_inquiries for select to authenticated using (public.is_admin());
create policy "admins clear inquiries"     on public.business_inquiries for delete to authenticated using (public.is_admin());

grant insert on public.subscribers, public.business_inquiries to anon, authenticated;
grant select, delete on public.subscribers, public.business_inquiries to authenticated;
grant select on public.featured to anon, authenticated;
grant insert, update, delete on public.featured to authenticated;
grant usage on all sequences in schema public to anon, authenticated;
