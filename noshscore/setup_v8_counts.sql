-- NoshScore v8: visit sources and button clicks, as daily totals only.
-- No visitor id, IP address, account or exact time is stored: each row is "this many, that day".
create table if not exists public.site_counts (
  day date not null,                    -- New York date
  event text not null check (event in ('visit','directions','waze','address','website','menu')),
  source text not null,                 -- fbgroup, instagram, google, direct...
  campaign text not null default '',    -- the rest of the link's tag, e.g. which Facebook group
  page text not null default '',        -- visit: the page they landed on. click: the page it happened on
  restaurant_id text not null default '',
  n integer not null default 1,
  primary key (day, event, source, campaign, page, restaurant_id)
);
alter table public.site_counts enable row level security;
revoke all on public.site_counts from anon, authenticated;

-- The only way the website can write. Bad input is ignored. Anyone can call it with the public key,
-- so a day that already has 5,000 rows only adds to one "(other)" row per event: junk can't fill the database.
create or replace function public.count_event(p_event text, p_source text, p_campaign text default '', p_page text default '', p_restaurant text default '')
returns void language plpgsql security definer set search_path = '' as $$
declare
  d date := (now() at time zone 'America/New_York')::date;
begin
  if p_event is null or p_event not in ('visit','directions','waze','address','website','menu')
     or coalesce(p_source, '') !~ '^[a-z0-9._-]{1,60}$'
     or coalesce(p_campaign, '') !~ '^[a-z0-9._-]{0,60}$'
     or coalesce(p_page, '') !~ '^(/[A-Za-z0-9/_#-]{0,150})?$'
     or coalesce(p_restaurant, '') !~ '^[a-z0-9-]{0,80}$' then
    return;
  end if;
  update public.site_counts set n = n + 1
   where day = d and event = p_event and source = p_source and campaign = coalesce(p_campaign, '')
     and page = coalesce(p_page, '') and restaurant_id = coalesce(p_restaurant, '');
  if found then return; end if;
  if (select count(*) from public.site_counts where day = d) >= 5000 then
    insert into public.site_counts as c (day, event, source) values (d, p_event, '(other)')
    on conflict (day, event, source, campaign, page, restaurant_id) do update set n = c.n + 1;
  else
    insert into public.site_counts as c (day, event, source, campaign, page, restaurant_id)
    values (d, p_event, p_source, coalesce(p_campaign, ''), coalesce(p_page, ''), coalesce(p_restaurant, ''))
    on conflict (day, event, source, campaign, page, restaurant_id) do update set n = c.n + 1;
  end if;
end $$;
revoke all on function public.count_event(text,text,text,text,text) from public;
grant execute on function public.count_event(text,text,text,text,text) to anon, authenticated;

-- Totals for the Admin page: the last p_days days, today included. Admins only.
create or replace function public.site_stats(p_days int default 7)
returns json language plpgsql stable security definer set search_path = '' as $$
declare
  since date := (now() at time zone 'America/New_York')::date - (greatest(1, least(p_days, 366)) - 1);
begin
  if public.is_admin() is not true then raise exception 'Admins only'; end if;
  return json_build_object(
    'since', since,
    'sources', (select coalesce(json_agg(t), '[]') from (
      select source, campaign, coalesce(sum(n) filter (where event = 'visit'), 0) visits, coalesce(sum(n) filter (where event <> 'visit'), 0) clicks
      from public.site_counts where day >= since group by 1, 2 order by 3 desc, 4 desc, 1, 2 limit 100) t),
    'buttons', (select coalesce(json_agg(t), '[]') from (
      select event, sum(n) clicks from public.site_counts where day >= since and event <> 'visit' group by 1 order by 2 desc) t),
    'places', (select coalesce(json_agg(t), '[]') from (
      select restaurant_id, sum(n) clicks from public.site_counts where day >= since and event <> 'visit' and restaurant_id <> '' group by 1 order by 2 desc, 1 limit 15) t),
    'pages', (select coalesce(json_agg(t), '[]') from (
      select page, sum(n) visits from public.site_counts where day >= since and event = 'visit' group by 1 order by 2 desc, 1 limit 15) t)
  );
end $$;
revoke all on function public.site_stats(int) from public, anon;
grant execute on function public.site_stats(int) to authenticated;
