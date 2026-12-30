-- NoshScore database setup
-- Paste this whole file into Supabase > SQL Editor > New query, then click Run.
-- Safe to run once on a new, empty project.

-- 1. Reviewer profiles (the name shown next to each review)
create table public.profiles (
  id uuid primary key references auth.users on delete cascade,
  display_name text not null check (char_length(display_name) between 2 and 40),
  created_at timestamptz not null default now()
);

-- 2. Admins (you). Admins can post the official score and remove any review.
create table public.admins (
  user_id uuid primary key references auth.users on delete cascade
);

-- 3. Reviews: one per person per restaurant, score 0.0 to 10.0
create table public.reviews (
  id bigint generated always as identity primary key,
  restaurant_id text not null check (char_length(restaurant_id) <= 120),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  score numeric(3,1) not null check (score >= 0 and score <= 10),
  body text check (char_length(body) <= 2000),
  is_official boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (restaurant_id, user_id)
);
create index reviews_restaurant_idx on public.reviews (restaurant_id);
create index reviews_user_idx on public.reviews (user_id);

-- 4. Reports: a bad review (review_id) or a wrong listing (restaurant_id: closed, moved, hechsher changed)
create table public.reports (
  id bigint generated always as identity primary key,
  review_id bigint references public.reviews on delete cascade,
  restaurant_id text check (char_length(restaurant_id) <= 120),
  kind text,
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  reason text check (char_length(reason) <= 500),
  created_at timestamptz not null default now(),
  check (review_id is not null or restaurant_id is not null),
  unique (review_id, user_id)
);

-- Helper: is the signed-in person an admin?
create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.admins where user_id = auth.uid());
$$;

-- Keep updated_at fresh
create or replace function public.touch_updated_at() returns trigger
language plpgsql as $$ begin new.updated_at = now(); return new; end $$;
create trigger reviews_touch before update on public.reviews
for each row execute function public.touch_updated_at();

-- Row-level security: who can read and write what
alter table public.profiles enable row level security;
alter table public.admins   enable row level security;
alter table public.reviews  enable row level security;
alter table public.reports  enable row level security;

create policy "profiles are public"      on public.profiles for select using (true);
create policy "make your own profile"    on public.profiles for insert to authenticated with check (id = auth.uid());
create policy "edit your own profile"    on public.profiles for update to authenticated using (id = auth.uid()) with check (id = auth.uid());

create policy "admins can see admins"    on public.admins for select to authenticated using (user_id = auth.uid());

create policy "reviews are public"       on public.reviews for select using (true);
create policy "write your own review"    on public.reviews for insert to authenticated
  with check (user_id = auth.uid() and (is_official = false or public.is_admin()));
create policy "edit your own review"     on public.reviews for update to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid() and (is_official = false or public.is_admin()));
create policy "delete own, admins any"   on public.reviews for delete to authenticated
  using (user_id = auth.uid() or public.is_admin());

create policy "report a review"          on public.reports for insert to authenticated with check (user_id = auth.uid());
create policy "admins read reports"      on public.reports for select to authenticated using (public.is_admin());
create policy "admins clear reports"     on public.reports for delete to authenticated using (public.is_admin());

-- Reviews with the reviewer's name
create view public.review_feed with (security_invoker = true) as
  select r.id, r.restaurant_id, r.user_id, r.score, r.body, r.is_official,
         r.created_at, r.updated_at, coalesce(p.display_name, 'Anonymous') as display_name
  from public.reviews r left join public.profiles p on p.id = r.user_id;

-- One row per restaurant: official score and community average
create view public.restaurant_scores with (security_invoker = true) as
  select restaurant_id,
         max(score) filter (where is_official)              as official_score,
         round(avg(score) filter (where not is_official), 1) as community_score,
         count(*) filter (where not is_official)            as community_count
  from public.reviews group by restaurant_id;

-- Listing problems (no names or emails), read by the weekly update job
create view public.listing_reports as
  select id, restaurant_id, kind, reason, created_at
  from public.reports where restaurant_id is not null;

grant select on public.review_feed, public.restaurant_scores, public.listing_reports to anon, authenticated;

-- Table permissions (newer Supabase projects don't grant these automatically).
-- Row-level security above still decides which rows each person can touch.
grant usage on schema public to anon, authenticated;
grant select on public.profiles, public.reviews to anon, authenticated;
grant insert, update on public.profiles to authenticated;
grant insert, update, delete on public.reviews to authenticated;
grant select on public.admins to authenticated;
grant select, insert, delete on public.reports to authenticated;
grant usage on all sequences in schema public to authenticated;
grant execute on function public.is_admin() to anon, authenticated;

-- ============================================================
-- AFTER you sign in on the site once, run this line by itself,
-- with your own email, to make yourself the official reviewer:
--
--   insert into public.admins (user_id)
--   select id from auth.users where email = 'YOUR-EMAIL@example.com';
-- ============================================================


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

-- NoshScore: email each contact message. A trigger pings the notify-contact Edge Function after every insert.
alter table public.contact_messages add column if not exists notified_at timestamptz;
create extension if not exists pg_net with schema extensions;
create or replace function public.ping_notify_contact() returns trigger
language plpgsql security definer set search_path = public, extensions as $$
begin
  perform net.http_post(
    url := 'https://emocjlbhxfzzumfyyqjo.supabase.co/functions/v1/notify-contact',
    body := '{}'::jsonb,
    headers := '{"Content-Type":"application/json"}'::jsonb);
  return new;
end $$;
drop trigger if exists contact_messages_notify on public.contact_messages;
create trigger contact_messages_notify after insert on public.contact_messages
  for each row execute function public.ping_notify_contact();
-- NoshScore v6: restaurant photos
-- Owners and visitors upload photos to a private bucket. Nothing is public until an
-- admin approves it; approval copies the photo into the public "photos" bucket.

-- Buckets: uploads are private, approved photos are public. Size and type limits stop abuse.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('photo-uploads', 'photo-uploads', false, 8388608, array['image/jpeg','image/png','image/webp']),
       ('photos', 'photos', true, 5242880, array['image/jpeg','image/webp'])
on conflict (id) do update set public = excluded.public, file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

-- Anyone can upload into the private bucket (no overwrite: there is no update policy).
drop policy if exists "photo uploads: anyone can add" on storage.objects;
create policy "photo uploads: anyone can add" on storage.objects for insert to anon, authenticated
  with check (bucket_id = 'photo-uploads');
drop policy if exists "photo uploads: admins read and remove" on storage.objects;
create policy "photo uploads: admins read and remove" on storage.objects for select to authenticated
  using (bucket_id = 'photo-uploads' and public.is_admin());
drop policy if exists "photo uploads: admins delete" on storage.objects;
create policy "photo uploads: admins delete" on storage.objects for delete to authenticated
  using (bucket_id = 'photo-uploads' and public.is_admin());
-- Only admins put photos into (or take them out of) the public bucket. Reading it is public.
drop policy if exists "photos: admins add" on storage.objects;
create policy "photos: admins add" on storage.objects for insert to authenticated
  with check (bucket_id = 'photos' and public.is_admin());
drop policy if exists "photos: admins delete" on storage.objects;
create policy "photos: admins delete" on storage.objects for delete to authenticated
  using (bucket_id = 'photos' and public.is_admin());

-- One row per uploaded photo
create table if not exists public.photo_submissions (
  id uuid primary key default gen_random_uuid(),
  restaurant_id text not null,
  upload_path text not null,
  public_path text,
  name text,
  email text,
  role text,                       -- 'owner', 'staff', 'customer'
  credit text,                     -- shown under the photo, e.g. "Photo: Robusta"
  consent boolean not null check (consent),
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  created_at timestamptz not null default now(),
  reviewed_at timestamptz
);
alter table public.photo_submissions enable row level security;

drop policy if exists "photo submissions: anyone can add" on public.photo_submissions;
create policy "photo submissions: anyone can add" on public.photo_submissions for insert to anon, authenticated
  with check (status = 'pending' and public_path is null and consent
              and length(coalesce(name,'')) <= 120 and length(coalesce(email,'')) <= 200);
drop policy if exists "photo submissions: admins manage" on public.photo_submissions;
create policy "photo submissions: admins manage" on public.photo_submissions for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

grant insert on public.photo_submissions to anon, authenticated;
grant select, update, delete on public.photo_submissions to authenticated;

-- What the site shows: approved photos only, never the uploader's email
create or replace view public.restaurant_photos as
  select id, restaurant_id, public_path, credit, created_at
  from public.photo_submissions where status = 'approved';
grant select on public.restaurant_photos to anon, authenticated;
-- Email the admin when photos come in (at most one email per restaurant every 15 minutes),
-- by adding a note to contact_messages, which already emails hello@noshscore.com.
create or replace function public.photo_upload_notice() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from public.contact_messages
                 where topic = 'other' and message like 'New photos of ' || new.restaurant_id || ' %'
                   and created_at > now() - interval '15 minutes') then
    insert into public.contact_messages (topic, name, email, message, user_id)
    values ('other', left(coalesce(new.name, 'Photo upload'), 80), coalesce(new.email, 'hello@noshscore.com'),
            'New photos of ' || new.restaurant_id || ' are waiting for approval (sent by '
              || coalesce(new.role, 'someone') || '). Review them at https://noshscore.com/#/admin', null);
  end if;
  return new;
end $$;
drop trigger if exists photo_upload_notice on public.photo_submissions;
create trigger photo_upload_notice after insert on public.photo_submissions
  for each row execute function public.photo_upload_notice();
-- Admins can also see and replace files in the public photos bucket (needed to re-approve a photo).
drop policy if exists "photos: admins read" on storage.objects;
create policy "photos: admins read" on storage.objects for select to authenticated
  using (bucket_id = 'photos' and public.is_admin());
drop policy if exists "photos: admins replace" on storage.objects;
create policy "photos: admins replace" on storage.objects for update to authenticated
  using (bucket_id = 'photos' and public.is_admin()) with check (bucket_id = 'photos' and public.is_admin());
-- NoshScore v7: outreach emails (photo requests to restaurants).
-- Rows are added from the SQL editor only. No policies, so the website and visitors can't read or add any.
create table if not exists public.outreach_emails (
  id bigserial primary key,
  kind text not null default 'restaurant' check (kind in ('test','restaurant')),
  restaurant_ids text[] not null default '{}',
  to_email text not null,
  subject text not null,
  body_text text not null,
  status text not null default 'queued' check (status in ('queued','sending','sent','failed','cancelled')),
  created_at timestamptz not null default now(),
  sent_at timestamptz,
  resend_id text,
  error text
);
alter table public.outreach_emails enable row level security;
revoke all on public.outreach_emails from anon, authenticated;

grant select, insert, update on public.outreach_emails to service_role;
grant usage, select on sequence public.outreach_emails_id_seq to service_role;

alter table public.outreach_emails add column if not exists send_after timestamptz;

-- NoshScore v11: email the admin when a restaurant owner sends the "For restaurant owners" form.
-- business_inquiries only saved to the database, so an owner's message (The Kosher Nosh, Dec 23, 2026)
-- sat in the Admin page with no email. Same pattern as photo_upload_notice: add a note to
-- contact_messages, whose trigger already emails hello@noshscore.com through notify-contact.
create or replace function public.business_inquiry_notice() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.contact_messages (topic, name, email, message, user_id)
  values ('listing', left(new.contact_name, 80), new.email,
          left('Restaurant owner message: ' || coalesce(new.restaurant_name, '(no restaurant name)')
            || coalesce(' (' || new.restaurant_id || ')', '') || ', ' || coalesce(new.interest, 'no topic') || E'.\n'
            || new.contact_name || coalesce(', ' || new.role, '') || ', ' || new.email || coalesce(', ' || new.phone, '') || E'\n'
            || coalesce(new.message, '(no message)') || E'\nReview it at https://noshscore.com/#/admin', 4000),
          null);
  return new;
end $$;
drop trigger if exists business_inquiry_notice on public.business_inquiries;
create trigger business_inquiry_notice after insert on public.business_inquiries
  for each row execute function public.business_inquiry_notice();
