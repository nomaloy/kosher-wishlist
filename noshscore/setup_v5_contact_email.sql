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
