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
