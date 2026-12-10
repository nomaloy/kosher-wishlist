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
