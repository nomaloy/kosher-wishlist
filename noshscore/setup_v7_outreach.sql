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
