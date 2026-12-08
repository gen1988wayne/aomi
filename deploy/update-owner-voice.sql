-- AOMI update: Features page votes + "Tell AOMI" messages (owner voice).
-- Paste into Supabase → SQL Editor → New query → Run (once).

-- Owner voice: café owners tell AOMI what they find useful.
-- 👍 / 👎 on each feature in Settings → Features, and free-text messages from
-- the "Tell AOMI" box. Owners see and change only their own; the AOMI crew
-- reads everything through the server (service role).

create table public.feature_votes (
  business_id uuid not null references public.businesses (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  feature text not null check (feature ~ '^[a-zA-Z]{2,40}$'),
  vote smallint not null check (vote in (-1, 1)),
  updated_at timestamptz not null default now(),
  primary key (business_id, user_id, feature)
);

create table public.app_feedback (
  id uuid primary key default gen_random_uuid(),
  business_id uuid references public.businesses (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  rating integer check (rating between 1 and 5),
  message text not null check (char_length(btrim(message)) between 1 and 1000),
  page text not null default '' check (char_length(page) <= 80),
  created_at timestamptz not null default now()
);
create index app_feedback_created_idx on public.app_feedback (created_at desc);

alter table public.feature_votes enable row level security;
alter table public.app_feedback enable row level security;
-- Your own votes, only for a business you belong to.
create policy feature_votes_own on public.feature_votes for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid() and public.has_business_role(business_id, '{owner,manager,cashier,kitchen,waiter}'));
create policy app_feedback_insert on public.app_feedback for insert to authenticated
  with check (user_id = auth.uid() and (business_id is null or public.has_business_role(business_id, '{owner,manager,cashier,kitchen,waiter}')));
create policy app_feedback_select on public.app_feedback for select to authenticated
  using (user_id = auth.uid());
revoke all on public.feature_votes, public.app_feedback from anon;
grant select, insert, update, delete on public.feature_votes to authenticated;
grant select, insert on public.app_feedback to authenticated;

-- Per feature: outlets with it switched on and 👍 / 👎 counts (demo left out). Server only.
create function public.feature_adoption() returns table (feature text, outlets_on integer, outlets_total integer)
language sql stable security definer set search_path = '' as $$
  with real_outlets as (
    select o.features from public.outlets o join public.businesses b on b.id = o.business_id where not b.is_demo
  ), keys as (
    select unnest(array['members', 'callWaiter', 'requestBill', 'feedback', 'splitByItem', 'splitEqual', 'moveTable', 'shifts', 'phoneScanner']) as k
  )
  select keys.k,
    (select count(*)::int from real_outlets r where coalesce(r.features ->> keys.k, 'true') <> 'false'),
    (select count(*)::int from real_outlets)
  from keys;
$$;
revoke execute on function public.feature_adoption() from public, anon, authenticated;
grant execute on function public.feature_adoption() to service_role;
