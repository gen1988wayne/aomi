-- AOMI update: Pop-ups for customers (safe to run again).
-- Paste into Supabase → SQL Editor → New query → Run.

-- Pop-ups: when a customer opens the QR menu, the self-pickup page or the
-- kiosk, the café can show a pop-up (picture + short text in EN/MS/ZH + a
-- button). The button can just close, open a menu item ("Try our new Matcha
-- Latte → Add"), open a category, or open a web link.
-- Each pop-up has its own on/off switch, start/end dates, days and hours
-- (outlet local time; an end before the start runs past midnight) and how
-- often a customer sees it: every visit, once a day or once only.
-- Free plan: freePopups (AOMI Crew → Plans & prices, default 1) switched on
-- at a time; CRM & vouchers (All-in Pro) has no limit. Safe to run again.

create table if not exists public.popups (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  outlet_id uuid not null references public.outlets (id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 1 and 60),
  title_ms text not null default '' check (char_length(title_ms) <= 60),
  title_zh text not null default '' check (char_length(title_zh) <= 60),
  body text not null default '' check (char_length(body) <= 300),
  body_ms text not null default '' check (char_length(body_ms) <= 300),
  body_zh text not null default '' check (char_length(body_zh) <= 300),
  image_path text check (image_path is null or char_length(image_path) <= 200),
  -- close = just "OK"; item / category = open it on the menu; link = open a web page
  action text not null default 'close' check (action in ('close', 'item', 'category', 'link')),
  item_id uuid references public.menu_items (id) on delete set null,
  category_id uuid references public.menu_categories (id) on delete set null,
  link_url text check (link_url is null or (link_url ~ '^https://[^\s]+$' and char_length(link_url) <= 300)),
  button_text text not null default '' check (char_length(button_text) <= 30),
  button_text_ms text not null default '' check (char_length(button_text_ms) <= 30),
  button_text_zh text not null default '' check (char_length(button_text_zh) <= 30),
  places text[] not null default array['table', 'pickup', 'kiosk']
    check (cardinality(places) between 1 and 3 and places <@ array['table', 'pickup', 'kiosk']),
  frequency text not null default 'day' check (frequency in ('visit', 'day', 'once')),
  starts_on date,
  ends_on date check (ends_on is null or starts_on is null or ends_on >= starts_on),
  days smallint[] not null default array[0, 1, 2, 3, 4, 5, 6]::smallint[] check (public.valid_days(days)),
  start_time time,
  end_time time,
  active boolean not null default true,
  sort integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint popups_hours_check check ((start_time is null) = (end_time is null) and (start_time is null or start_time <> end_time)),
  constraint popups_button_check check (
    (action <> 'item' or item_id is not null) and
    (action <> 'category' or category_id is not null) and
    (action <> 'link' or link_url is not null))
);
create index if not exists popups_outlet_idx on public.popups (outlet_id);

drop trigger if exists popups_tenant on public.popups;
create trigger popups_tenant before insert or update on public.popups
  for each row execute function public.check_menu_tenant();

-- Free plan pop-up count (AOMI Crew → Plans & prices; 1 if not set).
create or replace function public.free_popup_limit() returns integer
language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select least(greatest((value -> 'limits' ->> 'freePopups')::integer, 0), 50) from public.platform_settings
     where key = 'plans' and (value -> 'limits' ->> 'freePopups') ~ '^[0-9]{1,2}$'),
    1);
$$;

create or replace function public.popup_limit(p_outlet uuid) returns integer
language sql stable security definer set search_path = '' as $$
  select case when public.has_addon(p_outlet, 'crm_vouchers') then 1000 else public.free_popup_limit() end;
$$;
grant execute on function public.popup_limit(uuid) to authenticated, service_role;

-- Switching a pop-up on (or adding one switched on) past the plan's limit is refused.
create or replace function public.check_popup_limit() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.active and (tg_op = 'INSERT' or not old.active) then
    perform pg_advisory_xact_lock(hashtext('popups:' || new.outlet_id::text));
    if (select count(*) from public.popups p where p.outlet_id = new.outlet_id and p.active and p.id <> new.id)
       >= public.popup_limit(new.outlet_id) then
      raise exception 'popup_limit' using errcode = 'P0001';
    end if;
  end if;
  -- Only real edits count as a new version (customers see a "show once" pop-up again);
  -- reordering or switching it off and on doesn't.
  if tg_op = 'UPDATE' and (to_jsonb(new) - 'sort' - 'active' - 'updated_at') is distinct from (to_jsonb(old) - 'sort' - 'active' - 'updated_at') then
    new.updated_at := now();
  end if;
  return new;
end;
$$;
drop trigger if exists popups_limit on public.popups;
create trigger popups_limit before insert or update on public.popups
  for each row execute function public.check_popup_limit();

alter table public.popups enable row level security;
drop policy if exists popups_select on public.popups;
create policy popups_select on public.popups for select to authenticated
  using (public.can_access_outlet(business_id, outlet_id));
drop policy if exists popups_write on public.popups;
create policy popups_write on public.popups for all to authenticated
  using (public.has_business_role(business_id, '{owner,manager}') and public.can_access_outlet(business_id, outlet_id))
  with check (public.has_business_role(business_id, '{owner,manager}') and public.can_access_outlet(business_id, outlet_id));
revoke all on public.popups from anon;
grant select, insert, update, delete on public.popups to authenticated;
