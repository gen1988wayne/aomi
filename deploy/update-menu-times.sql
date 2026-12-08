-- AOMI update: Menu hours (by time of day) + happy-hour promotions.
-- Paste into Supabase → SQL Editor → New query → Run (once).

-- ===== 20261215000026_menu_times.sql =====
-- Menus by time of day and happy-hour pricing.
-- A category can be limited to some days and hours (e.g. Breakfast 07:00–11:00).
-- A promotion takes a % off the item price in chosen categories on chosen days
-- and hours (e.g. Happy hour: drinks 20% off, Mon–Fri 15:00–17:00).
-- Days: 0 = Sunday … 6 = Saturday. Times are the outlet's local time;
-- an end time earlier than the start runs past midnight.

create function public.valid_days(d smallint[]) returns boolean
language sql immutable set search_path = '' as $$
  select d is null or (cardinality(d) between 1 and 7 and d <@ array[0, 1, 2, 3, 4, 5, 6]::smallint[]);
$$;

alter table public.menu_categories
  add column available_days smallint[] check (public.valid_days(available_days)),
  add column available_from time,
  add column available_to time,
  add constraint menu_categories_hours_check check ((available_from is null) = (available_to is null) and (available_from is null or available_from <> available_to));

create table public.promotions (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  outlet_id uuid not null references public.outlets (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 40),
  name_ms text not null default '' check (char_length(name_ms) <= 40),
  name_zh text not null default '' check (char_length(name_zh) <= 40),
  -- 2000 = 20% off the item price (options keep their price)
  percent_off_bp integer not null check (percent_off_bp between 100 and 9000),
  -- null = every category
  category_ids uuid[],
  days smallint[] not null default array[0, 1, 2, 3, 4, 5, 6]::smallint[] check (public.valid_days(days)),
  start_time time not null,
  end_time time not null check (end_time <> start_time),
  active boolean not null default true,
  created_at timestamptz not null default now()
);
create index promotions_outlet_idx on public.promotions (outlet_id);

create trigger promotions_tenant before insert or update on public.promotions
  for each row execute function public.check_menu_tenant();

alter table public.promotions enable row level security;
create policy promotions_select on public.promotions for select to authenticated
  using (public.can_access_outlet(business_id, outlet_id));
create policy promotions_write on public.promotions for all to authenticated
  using (public.has_business_role(business_id, '{owner,manager}') and public.can_access_outlet(business_id, outlet_id))
  with check (public.has_business_role(business_id, '{owner,manager}') and public.can_access_outlet(business_id, outlet_id));
revoke all on public.promotions from anon;
grant select, insert, update, delete on public.promotions to authenticated;
