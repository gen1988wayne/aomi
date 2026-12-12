-- AOMI Eats: full database setup. Paste into Supabase → SQL Editor → New query → Run (once, on a NEW project).
-- Generated from supabase/migrations/* on 2026-12-01. Do not edit here.

-- ===== 20261127000001_foundation.sql =====
-- AOMI foundation: multi-tenant businesses, outlets, staff roles, profiles.
-- Every tenant table is protected by row-level security; a user only sees
-- businesses they are a member of, and outlets their membership allows.

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------
-- Types
-- ---------------------------------------------------------------------------
create type public.member_role as enum ('owner', 'manager', 'cashier', 'kitchen', 'waiter');

-- ---------------------------------------------------------------------------
-- Profiles (one per auth user)
-- ---------------------------------------------------------------------------
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text check (char_length(display_name) <= 80),
  locale text not null default 'en' check (locale in ('en', 'ms', 'zh')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Businesses (the tenant) and outlets (branches)
-- ---------------------------------------------------------------------------
create table public.businesses (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 1 and 80),
  -- 'fnb' = AOMI Eats, 'shop' = AOMI Shop (later). New products add values here.
  kind text not null default 'fnb' check (kind in ('fnb', 'shop')),
  country char(2) not null default 'MY',
  default_locale text not null default 'en' check (default_locale in ('en', 'ms', 'zh')),
  billing_currency text not null default 'MYR' check (billing_currency in ('MYR', 'USD')),
  created_by uuid not null references auth.users (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.outlets (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 80),
  currency text not null default 'MYR' check (currency in ('MYR', 'USD')),
  timezone text not null default 'Asia/Kuala_Lumpur',
  -- Taxes: basis points (600 = 6%). SST is charged on subtotal + service charge.
  sst_bp integer not null default 0 check (sst_bp between 0 and 10000),
  service_charge_bp integer not null default 0 check (service_charge_bp between 0 and 10000),
  cash_rounding boolean not null default true,
  -- Receipt details
  company_reg_no text check (char_length(company_reg_no) <= 40),
  sst_reg_no text check (char_length(sst_reg_no) <= 40),
  address text check (char_length(address) <= 300),
  phone text check (char_length(phone) <= 30),
  receipt_footer text check (char_length(receipt_footer) <= 200),
  -- Branding / display
  brand_color text not null default '#e2582b' check (brand_color ~ '^#[0-9a-fA-F]{6}$'),
  theme text not null default 'light' check (theme in ('light', 'dark')),
  logo_path text,
  cover_path text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index outlets_business_id_idx on public.outlets (business_id);

-- ---------------------------------------------------------------------------
-- Staff membership and roles
-- outlet_ids null = all outlets of the business.
-- ---------------------------------------------------------------------------
create table public.business_members (
  business_id uuid not null references public.businesses (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  role public.member_role not null,
  outlet_ids uuid[],
  created_at timestamptz not null default now(),
  primary key (business_id, user_id)
);
create index business_members_user_id_idx on public.business_members (user_id);

-- ---------------------------------------------------------------------------
-- updated_at
-- ---------------------------------------------------------------------------
create function public.touch_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end $$;

create trigger profiles_touch before update on public.profiles
  for each row execute function public.touch_updated_at();
create trigger businesses_touch before update on public.businesses
  for each row execute function public.touch_updated_at();
create trigger outlets_touch before update on public.outlets
  for each row execute function public.touch_updated_at();

-- ---------------------------------------------------------------------------
-- Access helpers (security definer so policies don't recurse through RLS)
-- ---------------------------------------------------------------------------
create function public.is_business_member(p_business uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.business_members m
    where m.business_id = p_business and m.user_id = (select auth.uid())
  );
$$;

create function public.has_business_role(p_business uuid, p_roles public.member_role[]) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.business_members m
    where m.business_id = p_business and m.user_id = (select auth.uid()) and m.role = any (p_roles)
  );
$$;

-- Takes the outlet's business id as well, so policies never need to look the
-- outlet row up (a row being inserted is not visible to that lookup yet).
create function public.can_access_outlet(p_business uuid, p_outlet uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.business_members m
    where m.business_id = p_business
      and m.user_id = (select auth.uid())
      and (m.outlet_ids is null or p_outlet = any (m.outlet_ids))
  );
$$;

-- ---------------------------------------------------------------------------
-- Integrity: a business always keeps at least one owner
-- ---------------------------------------------------------------------------
create function public.keep_one_owner() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if old.role = 'owner'
     and (tg_op = 'DELETE' or new.role <> 'owner')
     and exists (select 1 from public.businesses b where b.id = old.business_id)
     and not exists (
       select 1 from public.business_members m
       where m.business_id = old.business_id and m.role = 'owner' and m.user_id <> old.user_id
     ) then
    raise exception 'A business must keep at least one owner' using errcode = 'P0001';
  end if;
  return coalesce(new, old);
end $$;

create trigger business_members_keep_owner
  before update or delete on public.business_members
  for each row execute function public.keep_one_owner();

-- Outlet ids on a membership must belong to the same business.
create function public.check_member_outlets() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.outlet_ids is not null and exists (
    select 1 from unnest(new.outlet_ids) as x(id)
    where not exists (select 1 from public.outlets o where o.id = x.id and o.business_id = new.business_id)
  ) then
    raise exception 'Outlet does not belong to this business' using errcode = 'P0001';
  end if;
  return new;
end $$;

create trigger business_members_check_outlets
  before insert or update on public.business_members
  for each row execute function public.check_member_outlets();

-- ---------------------------------------------------------------------------
-- Profile on sign-up
-- ---------------------------------------------------------------------------
create function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id) values (new.id) on conflict do nothing;
  return new;
end $$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------------
-- Create business + first outlet + owner membership in one step
-- ---------------------------------------------------------------------------
create function public.create_business(
  p_name text,
  p_outlet_name text,
  p_currency text default 'MYR',
  p_locale text default 'en',
  p_kind text default 'fnb'
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_business uuid;
begin
  if v_uid is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;
  insert into public.businesses (name, kind, default_locale, billing_currency, created_by)
  values (btrim(p_name), p_kind, p_locale, p_currency, v_uid)
  returning id into v_business;
  insert into public.business_members (business_id, user_id, role) values (v_business, v_uid, 'owner');
  insert into public.outlets (business_id, name, currency)
  values (v_business, btrim(coalesce(nullif(btrim(p_outlet_name), ''), p_name)), p_currency);
  return v_business;
end $$;

revoke execute on function public.create_business(text, text, text, text, text) from public, anon;
grant execute on function public.create_business(text, text, text, text, text) to authenticated;

-- ---------------------------------------------------------------------------
-- Row-level security
-- ---------------------------------------------------------------------------
alter table public.profiles enable row level security;
alter table public.businesses enable row level security;
alter table public.outlets enable row level security;
alter table public.business_members enable row level security;

-- profiles: yourself, plus co-members of your businesses (to show staff names)
create policy profiles_select on public.profiles for select to authenticated
  using (
    id = (select auth.uid())
    or exists (
      select 1 from public.business_members them
      where them.user_id = profiles.id and public.is_business_member(them.business_id)
    )
  );
create policy profiles_update on public.profiles for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

-- businesses: members read; owners edit and delete; create only via create_business()
create policy businesses_select on public.businesses for select to authenticated
  using (public.is_business_member(id));
create policy businesses_update on public.businesses for update to authenticated
  using (public.has_business_role(id, '{owner}')) with check (public.has_business_role(id, '{owner}'));
create policy businesses_delete on public.businesses for delete to authenticated
  using (public.has_business_role(id, '{owner}'));

-- outlets: staff with access read; owners/managers create and edit; owners delete
create policy outlets_select on public.outlets for select to authenticated
  using (public.can_access_outlet(business_id, id));
create policy outlets_insert on public.outlets for insert to authenticated
  with check (public.has_business_role(business_id, '{owner,manager}'));
create policy outlets_update on public.outlets for update to authenticated
  using (public.has_business_role(business_id, '{owner,manager}') and public.can_access_outlet(business_id, id))
  with check (public.has_business_role(business_id, '{owner,manager}'));
create policy outlets_delete on public.outlets for delete to authenticated
  using (public.has_business_role(business_id, '{owner}'));

-- members: members see the staff list; only owners add, change or remove staff
create policy members_select on public.business_members for select to authenticated
  using (public.is_business_member(business_id));
create policy members_insert on public.business_members for insert to authenticated
  with check (public.has_business_role(business_id, '{owner}'));
create policy members_update on public.business_members for update to authenticated
  using (public.has_business_role(business_id, '{owner}'))
  with check (public.has_business_role(business_id, '{owner}'));
create policy members_delete on public.business_members for delete to authenticated
  using (public.has_business_role(business_id, '{owner}'));

-- Table privileges (RLS still applies). Anonymous visitors get nothing here;
-- the public QR menu will be served through dedicated read-only functions.
revoke all on public.profiles, public.businesses, public.outlets, public.business_members from anon;
grant select, update on public.profiles to authenticated;
grant select, update, delete on public.businesses to authenticated;
grant select, insert, update, delete on public.outlets to authenticated;
grant select, insert, update, delete on public.business_members to authenticated;

-- ===== 20261127000002_menu.sql =====
-- Menu: categories and items per outlet (prices are in the outlet's currency).
-- Option groups live on the item as JSON, checked by valid_option_groups().

create table public.menu_categories (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  outlet_id uuid not null references public.outlets (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 60),
  name_ms text not null default '' check (char_length(name_ms) <= 60),
  name_zh text not null default '' check (char_length(name_zh) <= 60),
  sort integer not null default 0,
  created_at timestamptz not null default now(),
  unique (outlet_id, name)
);
create index menu_categories_outlet_idx on public.menu_categories (outlet_id, sort);

-- Shape: [{name, name_ms, name_zh, required, maxPicks, choices: [{name, name_ms, name_zh, price}]}]
create function public.valid_option_groups(g jsonb) returns boolean
language plpgsql immutable set search_path = '' as $$
declare
  grp jsonb;
  ch jsonb;
begin
  if jsonb_typeof(g) <> 'array' or jsonb_array_length(g) > 10 then return false; end if;
  for grp in select * from jsonb_array_elements(g) loop
    if jsonb_typeof(grp) <> 'object'
       or jsonb_typeof(grp -> 'name') <> 'string' or char_length(btrim(grp ->> 'name')) not between 1 and 80
       or jsonb_typeof(grp -> 'required') <> 'boolean'
       or jsonb_typeof(grp -> 'maxPicks') <> 'number'
       or (grp ->> 'maxPicks')::numeric <> floor((grp ->> 'maxPicks')::numeric)
       or (grp ->> 'maxPicks')::numeric not between 1 and 20
       or jsonb_typeof(grp -> 'choices') <> 'array'
       or jsonb_array_length(grp -> 'choices') not between 1 and 30 then
      return false;
    end if;
    for ch in select * from jsonb_array_elements(grp -> 'choices') loop
      if jsonb_typeof(ch) <> 'object'
         or jsonb_typeof(ch -> 'name') <> 'string' or char_length(btrim(ch ->> 'name')) not between 1 and 80
         or jsonb_typeof(ch -> 'price') <> 'number'
         or (ch ->> 'price')::numeric <> floor((ch ->> 'price')::numeric)
         or (ch ->> 'price')::numeric not between 0 and 10000000 then
        return false;
      end if;
    end loop;
  end loop;
  return true;
end $$;

create table public.menu_items (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  outlet_id uuid not null references public.outlets (id) on delete cascade,
  category_id uuid references public.menu_categories (id) on delete set null,
  name text not null check (char_length(btrim(name)) between 1 and 80),
  name_ms text not null default '' check (char_length(name_ms) <= 80),
  name_zh text not null default '' check (char_length(name_zh) <= 80),
  description text not null default '' check (char_length(description) <= 300),
  -- Minor units (sen / cents) of the outlet's currency.
  price integer not null check (price between 0 and 10000000),
  option_groups jsonb not null default '[]' check (public.valid_option_groups(option_groups)),
  photo_path text check (char_length(photo_path) <= 300),
  sold_out boolean not null default false,
  sort integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index menu_items_outlet_idx on public.menu_items (outlet_id, sort);

create trigger menu_items_touch before update on public.menu_items
  for each row execute function public.touch_updated_at();

-- business_id must match the outlet; category must be in the same outlet.
create function public.check_menu_tenant() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.outlets o where o.id = new.outlet_id and o.business_id = new.business_id) then
    raise exception 'Outlet does not belong to this business' using errcode = 'P0001';
  end if;
  if tg_table_name = 'menu_items' then
    -- (nested: categories rows have no category_id field)
    if new.category_id is not null and not exists (
      select 1 from public.menu_categories c where c.id = new.category_id and c.outlet_id = new.outlet_id
    ) then
      raise exception 'Category does not belong to this outlet' using errcode = 'P0001';
    end if;
  end if;
  return new;
end $$;

create trigger menu_categories_tenant before insert or update on public.menu_categories
  for each row execute function public.check_menu_tenant();
create trigger menu_items_tenant before insert or update on public.menu_items
  for each row execute function public.check_menu_tenant();

-- ---------------------------------------------------------------------------
-- RLS: outlet staff read; owners and managers edit. Sold-out can be switched
-- by cashiers too (they see it first when the kitchen runs out).
-- ---------------------------------------------------------------------------
alter table public.menu_categories enable row level security;
alter table public.menu_items enable row level security;

create policy menu_categories_select on public.menu_categories for select to authenticated
  using (public.can_access_outlet(business_id, outlet_id));
create policy menu_categories_write on public.menu_categories for all to authenticated
  using (public.has_business_role(business_id, '{owner,manager}') and public.can_access_outlet(business_id, outlet_id))
  with check (public.has_business_role(business_id, '{owner,manager}') and public.can_access_outlet(business_id, outlet_id));

create policy menu_items_select on public.menu_items for select to authenticated
  using (public.can_access_outlet(business_id, outlet_id));
create policy menu_items_write on public.menu_items for all to authenticated
  using (public.has_business_role(business_id, '{owner,manager}') and public.can_access_outlet(business_id, outlet_id))
  with check (public.has_business_role(business_id, '{owner,manager}') and public.can_access_outlet(business_id, outlet_id));

revoke all on public.menu_categories, public.menu_items from anon;
grant select, insert, update, delete on public.menu_categories, public.menu_items to authenticated;

create function public.set_sold_out(p_item uuid, p_sold_out boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_business uuid;
  v_outlet uuid;
begin
  select business_id, outlet_id into v_business, v_outlet from public.menu_items where id = p_item;
  if v_business is null
     or not public.has_business_role(v_business, '{owner,manager,cashier}')
     or not public.can_access_outlet(v_business, v_outlet) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  update public.menu_items set sold_out = p_sold_out where id = p_item;
end $$;
revoke execute on function public.set_sold_out(uuid, boolean) from public, anon;
grant execute on function public.set_sold_out(uuid, boolean) to authenticated;

-- ---------------------------------------------------------------------------
-- Bulk import: all rows or nothing. Categories are matched by name
-- (case-insensitive) or created. Runs as the caller, so RLS applies.
-- p_items: [{category, name, name_ms, name_zh, description, price, soldOut, optionGroups}]
-- ---------------------------------------------------------------------------
create function public.import_menu_items(p_outlet uuid, p_items jsonb) returns integer
language plpgsql security invoker set search_path = '' as $$
declare
  v_business uuid;
  v_item jsonb;
  v_cat uuid;
  v_sort integer;
  v_cat_sort integer;
  v_count integer := 0;
begin
  select business_id into v_business from public.outlets where id = p_outlet;
  if v_business is null or not public.has_business_role(v_business, '{owner,manager}') then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) > 1000 then
    raise exception 'Too many items' using errcode = '22023';
  end if;
  select coalesce(max(sort), 0) into v_sort from public.menu_items where outlet_id = p_outlet;
  select coalesce(max(sort), 0) into v_cat_sort from public.menu_categories where outlet_id = p_outlet;
  for v_item in select * from jsonb_array_elements(p_items) loop
    select id into v_cat from public.menu_categories
      where outlet_id = p_outlet and lower(name) = lower(btrim(coalesce(v_item ->> 'category', 'Main')));
    if v_cat is null then
      v_cat_sort := v_cat_sort + 1;
      insert into public.menu_categories (business_id, outlet_id, name, sort)
      values (v_business, p_outlet, btrim(coalesce(nullif(v_item ->> 'category', ''), 'Main')), v_cat_sort)
      returning id into v_cat;
    end if;
    v_sort := v_sort + 1;
    insert into public.menu_items (business_id, outlet_id, category_id, name, name_ms, name_zh, description, price, sold_out, option_groups, sort)
    values (
      v_business, p_outlet, v_cat,
      btrim(v_item ->> 'name'),
      coalesce(v_item ->> 'name_ms', ''),
      coalesce(v_item ->> 'name_zh', ''),
      coalesce(v_item ->> 'description', ''),
      (v_item ->> 'price')::integer,
      coalesce((v_item ->> 'soldOut')::boolean, false),
      coalesce(v_item -> 'optionGroups', '[]'),
      v_sort
    );
    v_count := v_count + 1;
  end loop;
  return v_count;
end $$;
revoke execute on function public.import_menu_items(uuid, jsonb) from public, anon;
grant execute on function public.import_menu_items(uuid, jsonb) to authenticated;

-- ===== 20261127000003_media.sql =====
-- Public bucket for menu photos and branding (logo, cover, vouchers).
-- These images are shown on the public QR menu, so reads are public.
-- Paths: <business_id>/<outlet_id>/<file>. Only owners/managers with access
-- to that outlet may upload, replace or delete.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('media', 'media', true, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

create function public.can_edit_media(p_path text) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare
  parts text[] := string_to_array(p_path, '/');
  v_business uuid;
  v_outlet uuid;
  uuid_re constant text := '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
begin
  if array_length(parts, 1) <> 3 or parts[1] !~ uuid_re or parts[2] !~ uuid_re
     or parts[3] !~ '^[A-Za-z0-9_-]{1,80}\.(jpg|jpeg|png|webp)$' then
    return false;
  end if;
  v_business := parts[1]::uuid;
  v_outlet := parts[2]::uuid;
  return exists (select 1 from public.outlets o where o.id = v_outlet and o.business_id = v_business)
    and public.has_business_role(v_business, '{owner,manager}')
    and public.can_access_outlet(v_business, v_outlet);
end $$;

create policy media_select on storage.objects for select to authenticated
  using (bucket_id = 'media' and public.can_edit_media(name));
create policy media_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'media' and public.can_edit_media(name));
create policy media_update on storage.objects for update to authenticated
  using (bucket_id = 'media' and public.can_edit_media(name))
  with check (bucket_id = 'media' and public.can_edit_media(name));
create policy media_delete on storage.objects for delete to authenticated
  using (bucket_id = 'media' and public.can_edit_media(name));

-- ===== 20261127000004_tables.sql =====
-- Tables & QR codes, and the add-on entitlements that gate them.

-- ---------------------------------------------------------------------------
-- Add-ons per outlet. Written only by billing (service role); staff can read.
-- ---------------------------------------------------------------------------
create table public.outlet_addons (
  outlet_id uuid not null references public.outlets (id) on delete cascade,
  business_id uuid not null references public.businesses (id) on delete cascade,
  -- Ids match src/config/pricing.ts (AddonId), plus 'all_in_pro'.
  addon text not null check (addon ~ '^[a-z_]{1,40}$'),
  status text not null check (status in ('trialing', 'active', 'cancelled', 'expired')),
  current_period_end timestamptz,
  created_at timestamptz not null default now(),
  primary key (outlet_id, addon)
);
alter table public.outlet_addons enable row level security;
create policy outlet_addons_select on public.outlet_addons for select to authenticated
  using (public.can_access_outlet(business_id, outlet_id));
revoke all on public.outlet_addons from anon;
grant select on public.outlet_addons to authenticated;

create function public.has_addon(p_outlet uuid, p_addon text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.outlet_addons a
    where a.outlet_id = p_outlet
      and a.addon in (p_addon, 'all_in_pro')
      and a.status in ('trialing', 'active')
      and (a.current_period_end is null or a.current_period_end > now())
  );
$$;

-- Free plan: 5 tables (keep in sync with FREE_PLAN.maxTables in src/config/pricing.ts).
-- With Unlimited QR tables there is still a sanity cap.
create function public.table_limit(p_outlet uuid) returns integer
language sql stable security definer set search_path = '' as $$
  select case when public.has_addon(p_outlet, 'unlimited_tables') then 500 else 5 end;
$$;
grant execute on function public.table_limit(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Tables. qr_token is the secret in the customer's QR link (/t/<token>).
-- ---------------------------------------------------------------------------
create function public.new_qr_token() returns text
language sql volatile set search_path = '' as $$
  -- 122 random bits, URL-safe, 22 characters.
  select rtrim(translate(encode(uuid_send(gen_random_uuid()), 'base64'), '+/', '-_'), '=');
$$;

create table public.dining_tables (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  outlet_id uuid not null references public.outlets (id) on delete cascade,
  label text not null check (char_length(btrim(label)) between 1 and 20),
  sort integer not null default 0,
  qr_token text not null unique default public.new_qr_token(),
  created_at timestamptz not null default now(),
  unique (outlet_id, label)
);
create index dining_tables_outlet_idx on public.dining_tables (outlet_id, sort);

create trigger dining_tables_tenant before insert or update on public.dining_tables
  for each row execute function public.check_menu_tenant();

create function public.enforce_table_limit() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  -- Serialise concurrent inserts for the same outlet.
  perform pg_advisory_xact_lock(hashtext(new.outlet_id::text));
  if (select count(*) from public.dining_tables where outlet_id = new.outlet_id) >= public.table_limit(new.outlet_id) then
    raise exception 'Table limit reached' using errcode = 'P0001', hint = 'table_limit';
  end if;
  return new;
end $$;
create trigger dining_tables_limit before insert on public.dining_tables
  for each row execute function public.enforce_table_limit();

alter table public.dining_tables enable row level security;
create policy dining_tables_select on public.dining_tables for select to authenticated
  using (public.can_access_outlet(business_id, outlet_id));
create policy dining_tables_write on public.dining_tables for all to authenticated
  using (public.has_business_role(business_id, '{owner,manager}') and public.can_access_outlet(business_id, outlet_id))
  with check (public.has_business_role(business_id, '{owner,manager}') and public.can_access_outlet(business_id, outlet_id));
revoke all on public.dining_tables from anon;
-- qr_token is generated by the database only, so it is not in the column grants.
grant select, delete on public.dining_tables to authenticated;
grant insert (business_id, outlet_id, label, sort) on public.dining_tables to authenticated;
grant update (label, sort) on public.dining_tables to authenticated;

-- New QR code for one table (if a code was copied or misused). Old code stops working.
create function public.reset_table_qr(p_table uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_business uuid;
  v_outlet uuid;
  v_token text;
begin
  select business_id, outlet_id into v_business, v_outlet from public.dining_tables where id = p_table;
  if v_business is null
     or not public.has_business_role(v_business, '{owner,manager}')
     or not public.can_access_outlet(v_business, v_outlet) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  update public.dining_tables set qr_token = public.new_qr_token() where id = p_table returning qr_token into v_token;
  return v_token;
end $$;
revoke execute on function public.reset_table_qr(uuid) from public, anon;
grant execute on function public.reset_table_qr(uuid) to authenticated;

-- New businesses start with 5 tables (Table 1–5) on their first outlet.
create or replace function public.create_business(
  p_name text,
  p_outlet_name text,
  p_currency text default 'MYR',
  p_locale text default 'en',
  p_kind text default 'fnb'
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_business uuid;
  v_outlet uuid;
begin
  if v_uid is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;
  insert into public.businesses (name, kind, default_locale, billing_currency, created_by)
  values (btrim(p_name), p_kind, p_locale, p_currency, v_uid)
  returning id into v_business;
  insert into public.business_members (business_id, user_id, role) values (v_business, v_uid, 'owner');
  insert into public.outlets (business_id, name, currency)
  values (v_business, btrim(coalesce(nullif(btrim(p_outlet_name), ''), p_name)), p_currency)
  returning id into v_outlet;
  if p_kind = 'fnb' then
    insert into public.dining_tables (business_id, outlet_id, label, sort)
    select v_business, v_outlet, n::text, n from generate_series(1, 5) as n;
  end if;
  return v_business;
end $$;

-- Existing F&B outlets without tables get Table 1–5.
insert into public.dining_tables (business_id, outlet_id, label, sort)
select o.business_id, o.id, n::text, n
from public.outlets o
join public.businesses b on b.id = o.business_id and b.kind = 'fnb'
cross join generate_series(1, 5) as n
where not exists (select 1 from public.dining_tables t where t.outlet_id = o.id);

-- ===== 20261127000005_orders.sql =====
-- Orders and order lines (shared by QR ordering, kitchen and cashier).
-- Lines snapshot name, options and price at order time, so later menu edits
-- never change a placed order. Orders are created only by create_order(),
-- called from the server after it has priced every line.

create type public.order_status as enum ('new', 'preparing', 'ready', 'served');

create table public.orders (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  outlet_id uuid not null references public.outlets (id) on delete cascade,
  table_id uuid references public.dining_tables (id) on delete set null,
  -- Where the bill lives: a table label ("3", "Patio 1") or a counter name ("Takeaway 12").
  table_label text not null check (char_length(table_label) between 1 and 40),
  order_no text not null,
  source text not null check (source in ('qr', 'pos')),
  customer_name text check (char_length(customer_name) <= 40),
  -- Random id kept in the customer's browser; lets them see their own order status.
  customer_session uuid,
  status public.order_status not null default 'new',
  subtotal integer not null check (subtotal >= 0),
  created_by uuid references auth.users (id),
  created_at timestamptz not null default now(),
  status_changed_at timestamptz not null default now(),
  cancelled_at timestamptz,
  cancel_reason text check (char_length(cancel_reason) <= 80),
  cancel_note text check (char_length(cancel_note) <= 200),
  cancelled_by uuid references auth.users (id)
);
create index orders_outlet_open_idx on public.orders (outlet_id, created_at desc);
create index orders_session_idx on public.orders (customer_session) where customer_session is not null;

create table public.order_lines (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders (id) on delete cascade,
  business_id uuid not null references public.businesses (id) on delete cascade,
  outlet_id uuid not null references public.outlets (id) on delete cascade,
  item_id uuid references public.menu_items (id) on delete set null,
  position integer not null,
  name text not null,
  name_ms text not null default '',
  name_zh text not null default '',
  -- [{group, choice, price}] as chosen
  options jsonb not null default '[]',
  note text not null default '' check (char_length(note) <= 120),
  unit_price integer not null check (unit_price >= 0),
  qty integer not null check (qty between 1 and 50),
  unique (order_id, position)
);
create index order_lines_order_idx on public.order_lines (order_id);

-- Per-outlet, per-day counters for order numbers (Q001, C001) and, later, receipts.
create table public.daily_counters (
  outlet_id uuid not null references public.outlets (id) on delete cascade,
  day date not null,
  kind text not null,
  last integer not null default 0,
  primary key (outlet_id, day, kind)
);
alter table public.daily_counters enable row level security;
revoke all on public.daily_counters from anon, authenticated;

create function public.next_daily_number(p_outlet uuid, p_kind text) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_day date;
  v_n integer;
begin
  select (now() at time zone o.timezone)::date into v_day from public.outlets o where o.id = p_outlet;
  insert into public.daily_counters (outlet_id, day, kind, last) values (p_outlet, v_day, p_kind, 1)
  on conflict (outlet_id, day, kind) do update set last = public.daily_counters.last + 1
  returning last into v_n;
  return v_n;
end $$;
revoke execute on function public.next_daily_number(uuid, text) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- create_order: server-only (service role). The caller has already validated
-- and priced lines; this re-checks that every item belongs to the outlet and
-- is not sold out, applies spam limits, numbers the order and inserts it.
-- p_lines: [{itemId, qty, unitPrice, options:[{group,choice,price}], note}]
-- ---------------------------------------------------------------------------
create function public.create_order(
  p_outlet uuid,
  p_table uuid,
  p_table_label text,
  p_source text,
  p_customer_name text,
  p_session uuid,
  p_created_by uuid,
  p_lines jsonb
) returns table (order_id uuid, order_no text)
language plpgsql security definer set search_path = '' as $$
declare
  v_business uuid;
  v_label text := p_table_label;
  v_line jsonb;
  v_item record;
  v_pos integer := 0;
  v_sub integer := 0;
  v_id uuid;
  v_no text;
begin
  select business_id into v_business from public.outlets where id = p_outlet;
  if v_business is null then raise exception 'Unknown outlet' using errcode = 'P0001'; end if;
  if jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) not between 1 and 30 then
    raise exception 'Order must have 1 to 30 lines' using errcode = 'P0001', hint = 'lines';
  end if;
  if p_table is not null then
    select label into v_label from public.dining_tables where id = p_table and outlet_id = p_outlet;
    if v_label is null then raise exception 'Unknown table' using errcode = 'P0001'; end if;
  end if;
  if v_label is null or char_length(btrim(v_label)) = 0 then
    raise exception 'Missing table' using errcode = 'P0001';
  end if;
  -- Spam guard for public QR orders: 10 orders per table per 10 minutes.
  if p_source = 'qr' and (
    select count(*) from public.orders
    where outlet_id = p_outlet and table_id = p_table and created_at > now() - interval '10 minutes'
  ) >= 10 then
    raise exception 'Too many orders' using errcode = 'P0001', hint = 'rate';
  end if;

  insert into public.orders (business_id, outlet_id, table_id, table_label, order_no, source, customer_name, customer_session, subtotal, created_by)
  values (
    v_business, p_outlet, p_table, btrim(v_label),
    (case when p_source = 'qr' then 'Q' else 'C' end) || lpad(public.next_daily_number(p_outlet, 'order')::text, 3, '0'),
    p_source, nullif(btrim(coalesce(p_customer_name, '')), ''), p_session, 0, p_created_by
  )
  returning id, orders.order_no into v_id, v_no;

  for v_line in select * from jsonb_array_elements(p_lines) loop
    select id, name, name_ms, name_zh, sold_out into v_item
      from public.menu_items where id = (v_line ->> 'itemId')::uuid and outlet_id = p_outlet;
    if v_item.id is null then
      raise exception 'Item not on this menu' using errcode = 'P0001', hint = 'item';
    end if;
    if v_item.sold_out then
      raise exception 'Item sold out' using errcode = 'P0001', hint = 'soldout:' || v_item.id;
    end if;
    v_pos := v_pos + 1;
    insert into public.order_lines (order_id, business_id, outlet_id, item_id, position, name, name_ms, name_zh, options, note, unit_price, qty)
    values (
      v_id, v_business, p_outlet, v_item.id, v_pos, v_item.name, v_item.name_ms, v_item.name_zh,
      coalesce(v_line -> 'options', '[]'), left(coalesce(v_line ->> 'note', ''), 120),
      (v_line ->> 'unitPrice')::integer, (v_line ->> 'qty')::integer
    );
    v_sub := v_sub + (v_line ->> 'unitPrice')::integer * (v_line ->> 'qty')::integer;
  end loop;

  update public.orders set subtotal = v_sub where id = v_id;
  return query select v_id, v_no;
end $$;
revoke execute on function public.create_order(uuid, uuid, text, text, text, uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.create_order(uuid, uuid, text, text, text, uuid, uuid, jsonb) to service_role;

-- ---------------------------------------------------------------------------
-- RLS: outlet staff read orders and lines. Changes go through functions
-- (status moves, cancel, payment) added with the kitchen and cashier.
-- ---------------------------------------------------------------------------
alter table public.orders enable row level security;
alter table public.order_lines enable row level security;
create policy orders_select on public.orders for select to authenticated
  using (public.can_access_outlet(business_id, outlet_id));
create policy order_lines_select on public.order_lines for select to authenticated
  using (public.can_access_outlet(business_id, outlet_id));
revoke all on public.orders, public.order_lines from anon;
grant select on public.orders, public.order_lines to authenticated;

-- ===== 20261127000006_kitchen.sql =====
-- Kitchen screens: tablets paired by a secret link (no staff login on the
-- device). Each screen can show only some categories and has its own alert.

create table public.kitchen_screens (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  outlet_id uuid not null references public.outlets (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 40),
  -- Alert sound id (see src/modules/kitchen/sounds.ts).
  sound text not null default 'bell' check (sound ~ '^[a-z]{1,20}$'),
  -- null = all categories; otherwise only lines from these categories.
  category_ids uuid[],
  token text not null unique default public.new_qr_token(),
  created_at timestamptz not null default now(),
  last_seen_at timestamptz
);
create index kitchen_screens_outlet_idx on public.kitchen_screens (outlet_id);

create trigger kitchen_screens_tenant before insert or update on public.kitchen_screens
  for each row execute function public.check_menu_tenant();

alter table public.kitchen_screens enable row level security;
create policy kitchen_screens_select on public.kitchen_screens for select to authenticated
  using (public.can_access_outlet(business_id, outlet_id));
create policy kitchen_screens_write on public.kitchen_screens for all to authenticated
  using (public.has_business_role(business_id, '{owner,manager}') and public.can_access_outlet(business_id, outlet_id))
  with check (public.has_business_role(business_id, '{owner,manager}') and public.can_access_outlet(business_id, outlet_id));
revoke all on public.kitchen_screens from anon;
grant select, delete on public.kitchen_screens to authenticated;
grant insert (business_id, outlet_id, name, sound, category_ids) on public.kitchen_screens to authenticated;
grant update (name, sound, category_ids) on public.kitchen_screens to authenticated;

-- Category of each order line (for kitchen routing); snapshot at order time.
alter table public.order_lines add column category_id uuid;

create or replace function public.set_line_category() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.item_id is not null and new.category_id is null then
    select category_id into new.category_id from public.menu_items where id = new.item_id;
  end if;
  return new;
end $$;
create trigger order_lines_category before insert on public.order_lines
  for each row execute function public.set_line_category();

-- ---------------------------------------------------------------------------
-- Move an order between New / Preparing / Ready / Served (staff, any role at
-- the outlet). Device screens use the server, which checks the screen token.
-- ---------------------------------------------------------------------------
create function public.set_order_status(p_order uuid, p_status public.order_status) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_business uuid;
  v_outlet uuid;
begin
  select business_id, outlet_id into v_business, v_outlet from public.orders where id = p_order and cancelled_at is null;
  if v_business is null or not public.can_access_outlet(v_business, v_outlet) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  update public.orders set status = p_status, status_changed_at = now() where id = p_order and status <> p_status;
end $$;
revoke execute on function public.set_order_status(uuid, public.order_status) from public, anon;
grant execute on function public.set_order_status(uuid, public.order_status) to authenticated;

-- ===== 20261127000007_cashier.sql =====
-- Cashier: payment methods, bills (receipts), removing items, cancelling
-- orders, moving tables, paying (whole or split) and voiding.
--
-- The database is the authority for money: totals are computed here from the
-- unpaid order lines and the outlet's tax settings, never taken from the
-- browser. calc_totals() mirrors src/modules/money/money.ts (tested in both).

-- ---------------------------------------------------------------------------
-- Outlet settings used by the cashier
-- ---------------------------------------------------------------------------
alter table public.outlets
  add column payment_methods jsonb not null default
    '[{"id":"cash","on":true,"cash":true},{"id":"card","on":true},{"id":"tng","on":true},{"id":"grab","on":true},{"id":"duitnow","on":true}]'
    check (jsonb_typeof(payment_methods) = 'array' and jsonb_array_length(payment_methods) <= 30);

-- ---------------------------------------------------------------------------
-- Money: same rules as money.ts
-- ---------------------------------------------------------------------------
create function public.div_round_half_up(n bigint, d bigint) returns bigint
language sql immutable set search_path = '' as $$
  select sign(n) * floor((2 * abs(n) + d) / (2 * d))::bigint;
$$;

create function public.round_cash(amount integer, unit integer) returns integer
language sql immutable set search_path = '' as $$
  select case when unit <= 1 then amount
    else sign(amount)::integer * (case when (abs(amount) % unit) * 2 < unit
      then abs(amount) - abs(amount) % unit
      else abs(amount) - abs(amount) % unit + unit end) end;
$$;

create type public.bill_totals as (subtotal integer, service_charge integer, sst integer, rounding integer, total integer);

create function public.calc_totals(p_subtotal integer, p_service_bp integer, p_sst_bp integer, p_cash_rounding boolean, p_currency text, p_is_cash boolean)
returns public.bill_totals
language plpgsql immutable set search_path = '' as $$
declare
  r public.bill_totals;
  before_rounding integer;
begin
  r.subtotal := p_subtotal;
  r.service_charge := public.div_round_half_up(p_subtotal::bigint * p_service_bp, 10000);
  r.sst := public.div_round_half_up((p_subtotal + r.service_charge)::bigint * p_sst_bp, 10000);
  before_rounding := r.subtotal + r.service_charge + r.sst;
  r.total := case when p_is_cash and p_cash_rounding
    then public.round_cash(before_rounding, case p_currency when 'MYR' then 5 else 1 end)
    else before_rounding end;
  r.rounding := r.total - before_rounding;
  return r;
end $$;

-- ---------------------------------------------------------------------------
-- Bills = receipts. Lines are snapshotted for printing and reports.
-- ---------------------------------------------------------------------------
create table public.bills (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  outlet_id uuid not null references public.outlets (id) on delete cascade,
  receipt_no text not null,
  table_label text not null,
  split boolean not null default false,
  method_id text not null,
  method_name text not null default '',
  is_cash boolean not null,
  currency text not null,
  service_bp integer not null,
  sst_bp integer not null,
  subtotal integer not null,
  service_charge integer not null,
  sst integer not null,
  rounding integer not null,
  total integer not null,
  cash_received integer check (cash_received is null or cash_received >= total),
  order_nos text[] not null,
  -- [{name, name_zh, options:[...], unitPrice, qty}]
  items jsonb not null,
  paid_at timestamptz not null default now(),
  paid_by uuid references auth.users (id),
  voided_at timestamptz,
  void_reason text,
  void_note text,
  voided_by uuid references auth.users (id),
  unique (outlet_id, receipt_no)
);
create index bills_outlet_paid_idx on public.bills (outlet_id, paid_at desc);

alter table public.order_lines add column bill_id uuid references public.bills (id) on delete set null;
create index order_lines_bill_idx on public.order_lines (bill_id) where bill_id is not null;
-- Lines are moved between orders' bills; positions only need to be unique while ordering.
alter table public.order_lines drop constraint order_lines_order_id_position_key;

create table public.order_line_removals (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  outlet_id uuid not null references public.outlets (id) on delete cascade,
  order_id uuid not null references public.orders (id) on delete cascade,
  name text not null,
  unit_price integer not null,
  qty integer not null,
  reason text not null,
  note text not null default '',
  removed_by uuid references auth.users (id),
  removed_at timestamptz not null default now()
);

alter table public.bills enable row level security;
alter table public.order_line_removals enable row level security;
create policy bills_select on public.bills for select to authenticated
  using (public.can_access_outlet(business_id, outlet_id));
create policy removals_select on public.order_line_removals for select to authenticated
  using (public.can_access_outlet(business_id, outlet_id));
revoke all on public.bills, public.order_line_removals from anon;
grant select on public.bills, public.order_line_removals to authenticated;

-- Staff who may take orders / payments at this outlet.
create function public.require_cashier(p_business uuid, p_outlet uuid) returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.has_business_role(p_business, '{owner,manager,cashier,waiter}')
     or not public.can_access_outlet(p_business, p_outlet) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
end $$;

create function public.recalc_order(p_order uuid) returns void
language sql security definer set search_path = '' as $$
  update public.orders set subtotal = coalesce((select sum(unit_price * qty) from public.order_lines where order_id = p_order), 0)
  where id = p_order;
$$;

-- ---------------------------------------------------------------------------
-- Remove some units of one unpaid line (reason required).
-- ---------------------------------------------------------------------------
create function public.remove_order_line(p_line uuid, p_qty integer, p_reason text, p_note text default '') returns void
language plpgsql security definer set search_path = '' as $$
declare
  l record;
begin
  select ol.*, o.cancelled_at into l from public.order_lines ol join public.orders o on o.id = ol.order_id where ol.id = p_line for update of ol;
  if l.id is null then raise exception 'Unknown line' using errcode = 'P0001'; end if;
  perform public.require_cashier(l.business_id, l.outlet_id);
  if l.bill_id is not null or l.cancelled_at is not null then raise exception 'Line is already paid or cancelled' using errcode = 'P0001', hint = 'state'; end if;
  if p_qty is null or p_qty < 1 or p_qty > l.qty then raise exception 'Bad quantity' using errcode = 'P0001'; end if;
  if char_length(btrim(coalesce(p_reason, ''))) = 0 then raise exception 'Reason required' using errcode = 'P0001', hint = 'reason'; end if;
  insert into public.order_line_removals (business_id, outlet_id, order_id, name, unit_price, qty, reason, note, removed_by)
  values (l.business_id, l.outlet_id, l.order_id, l.name, l.unit_price, p_qty, left(p_reason, 80), left(coalesce(p_note, ''), 200), auth.uid());
  if p_qty = l.qty then delete from public.order_lines where id = p_line;
  else update public.order_lines set qty = qty - p_qty where id = p_line; end if;
  perform public.recalc_order(l.order_id);
  -- An order with nothing left is cancelled with the same reason.
  if not exists (select 1 from public.order_lines where order_id = l.order_id) then
    update public.orders set cancelled_at = now(), cancel_reason = left(p_reason, 80), cancel_note = left(coalesce(p_note, ''), 200), cancelled_by = auth.uid()
    where id = l.order_id;
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- Cancel a whole order (nothing on it may be paid).
-- ---------------------------------------------------------------------------
create function public.cancel_order(p_order uuid, p_reason text, p_note text default '') returns void
language plpgsql security definer set search_path = '' as $$
declare
  o record;
begin
  select * into o from public.orders where id = p_order for update;
  if o.id is null then raise exception 'Unknown order' using errcode = 'P0001'; end if;
  perform public.require_cashier(o.business_id, o.outlet_id);
  if o.cancelled_at is not null then raise exception 'Already cancelled' using errcode = 'P0001', hint = 'state'; end if;
  if exists (select 1 from public.order_lines where order_id = p_order and bill_id is not null) then
    raise exception 'Part of this order is paid' using errcode = 'P0001', hint = 'paid';
  end if;
  if char_length(btrim(coalesce(p_reason, ''))) = 0 then raise exception 'Reason required' using errcode = 'P0001', hint = 'reason'; end if;
  update public.orders set cancelled_at = now(), cancel_reason = left(p_reason, 80), cancel_note = left(coalesce(p_note, ''), 200), cancelled_by = auth.uid()
  where id = p_order;
end $$;

-- ---------------------------------------------------------------------------
-- Move every open order of a table to another table; a busy target merges.
-- p_to_table: a dining table id, or null with p_to_label for a counter name.
-- ---------------------------------------------------------------------------
create function public.move_table(p_outlet uuid, p_from_label text, p_to_table uuid, p_to_label text default null) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_business uuid;
  v_label text := p_to_label;
  v_n integer;
begin
  select business_id into v_business from public.outlets where id = p_outlet;
  if v_business is null then raise exception 'Unknown outlet' using errcode = 'P0001'; end if;
  perform public.require_cashier(v_business, p_outlet);
  if p_to_table is not null then
    select label into v_label from public.dining_tables where id = p_to_table and outlet_id = p_outlet;
    if v_label is null then raise exception 'Unknown table' using errcode = 'P0001'; end if;
  end if;
  if v_label is null or char_length(btrim(v_label)) = 0 or btrim(v_label) = p_from_label then
    raise exception 'Bad target' using errcode = 'P0001';
  end if;
  update public.orders o set table_id = p_to_table, table_label = btrim(v_label)
  where o.outlet_id = p_outlet and o.table_label = p_from_label and o.cancelled_at is null
    and exists (select 1 from public.order_lines l where l.order_id = o.id and l.bill_id is null);
  get diagnostics v_n = row_count;
  return v_n;
end $$;

-- ---------------------------------------------------------------------------
-- Pay. p_picks null = the whole open bill of the table; otherwise
-- [{"lineId": "...", "qty": n}] for a split. Partly-taken lines are cut in two.
-- ---------------------------------------------------------------------------
create function public.pay_bill(
  p_outlet uuid,
  p_table_label text,
  p_picks jsonb,
  p_method text,
  p_cash_received integer default null
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_outlet record;
  v_method jsonb;
  v_is_cash boolean;
  v_bill uuid := gen_random_uuid();
  v_split boolean := p_picks is not null;
  v_pick jsonb;
  v_line record;
  v_sub integer;
  v_tot public.bill_totals;
  v_day text;
  v_no text;
begin
  select * into v_outlet from public.outlets where id = p_outlet;
  if v_outlet.id is null then raise exception 'Unknown outlet' using errcode = 'P0001'; end if;
  perform public.require_cashier(v_outlet.business_id, p_outlet);
  select m into v_method from jsonb_array_elements(v_outlet.payment_methods) m where m ->> 'id' = p_method and (m ->> 'on')::boolean;
  if v_method is null then raise exception 'Payment method not available' using errcode = 'P0001', hint = 'method'; end if;
  v_is_cash := coalesce((v_method ->> 'cash')::boolean, false);

  -- Lock this table's open lines so two tills can't pay the same items.
  perform 1 from public.order_lines l join public.orders o on o.id = l.order_id
  where o.outlet_id = p_outlet and o.table_label = p_table_label and o.cancelled_at is null and l.bill_id is null
  for update of l;

  -- Bill row first (totals filled in below), so lines can reference it.
  insert into public.bills (id, business_id, outlet_id, receipt_no, table_label, split, method_id, method_name, is_cash, currency,
    service_bp, sst_bp, subtotal, service_charge, sst, rounding, total, order_nos, items, paid_by)
  values (v_bill, v_outlet.business_id, p_outlet, 'pending-' || v_bill, p_table_label, v_split, p_method, coalesce(v_method ->> 'name', ''), v_is_cash,
    v_outlet.currency, v_outlet.service_charge_bp, v_outlet.sst_bp, 0, 0, 0, 0, 0, '{}', '[]', auth.uid());

  if not v_split then
    update public.order_lines l set bill_id = v_bill
    from public.orders o
    where o.id = l.order_id and o.outlet_id = p_outlet and o.table_label = p_table_label and o.cancelled_at is null and l.bill_id is null;
  else
    if jsonb_typeof(p_picks) <> 'array' or jsonb_array_length(p_picks) = 0 then
      raise exception 'Nothing picked' using errcode = 'P0001', hint = 'empty';
    end if;
    for v_pick in select * from jsonb_array_elements(p_picks) loop
      select l.* into v_line from public.order_lines l join public.orders o on o.id = l.order_id
      where l.id = (v_pick ->> 'lineId')::uuid and o.outlet_id = p_outlet and o.table_label = p_table_label
        and o.cancelled_at is null and l.bill_id is null;
      if v_line.id is null then raise exception 'Line not on this bill' using errcode = 'P0001', hint = 'line'; end if;
      if (v_pick ->> 'qty')::integer < 1 or (v_pick ->> 'qty')::integer > v_line.qty then
        raise exception 'Bad quantity' using errcode = 'P0001', hint = 'qty';
      end if;
      if (v_pick ->> 'qty')::integer = v_line.qty then
        update public.order_lines set bill_id = v_bill where id = v_line.id;
      else
        update public.order_lines set qty = qty - (v_pick ->> 'qty')::integer where id = v_line.id;
        insert into public.order_lines (order_id, business_id, outlet_id, item_id, position, name, name_ms, name_zh, options, note, unit_price, qty, category_id, bill_id)
        values (v_line.order_id, v_line.business_id, v_line.outlet_id, v_line.item_id, v_line.position, v_line.name, v_line.name_ms, v_line.name_zh,
          v_line.options, v_line.note, v_line.unit_price, (v_pick ->> 'qty')::integer, v_line.category_id, v_bill);
      end if;
    end loop;
  end if;

  select coalesce(sum(unit_price * qty), 0) into v_sub from public.order_lines where bill_id = v_bill;
  if v_sub = 0 and not exists (select 1 from public.order_lines where bill_id = v_bill) then
    raise exception 'Nothing to pay' using errcode = 'P0001', hint = 'empty';
  end if;
  v_tot := public.calc_totals(v_sub, v_outlet.service_charge_bp, v_outlet.sst_bp, v_outlet.cash_rounding, v_outlet.currency, v_is_cash);
  if p_cash_received is not null and (not v_is_cash or p_cash_received < v_tot.total) then
    raise exception 'Cash received is less than the total' using errcode = 'P0001', hint = 'short';
  end if;

  v_day := to_char(now() at time zone v_outlet.timezone, 'YYMMDD');
  v_no := v_day || '-' || lpad(public.next_daily_number(p_outlet, 'receipt')::text, 3, '0');

  update public.bills b set
    receipt_no = v_no,
    subtotal = v_tot.subtotal, service_charge = v_tot.service_charge, sst = v_tot.sst, rounding = v_tot.rounding, total = v_tot.total,
    cash_received = p_cash_received,
    order_nos = (select array_agg(distinct o.order_no order by o.order_no) from public.order_lines l join public.orders o on o.id = l.order_id where l.bill_id = v_bill),
    items = (select coalesce(jsonb_agg(jsonb_build_object('name', g.name, 'name_zh', g.name_zh, 'options', g.options, 'unitPrice', g.unit_price, 'qty', g.qty) order by g.first_pos), '[]')
             from (select l.name, l.name_zh, l.options, l.unit_price, sum(l.qty) as qty, min(o.created_at::text || lpad(l.position::text, 4, '0')) as first_pos
                   from public.order_lines l join public.orders o on o.id = l.order_id
                   where l.bill_id = v_bill group by l.item_id, l.name, l.name_zh, l.options, l.unit_price) g)
  where b.id = v_bill;
  return v_bill;
end $$;

-- ---------------------------------------------------------------------------
-- Void a receipt: its lines go back on the table's bill, re-joined with any
-- unpaid line of the same item, options, note and price in the same order.
-- ---------------------------------------------------------------------------
create function public.void_bill(p_bill uuid, p_reason text, p_note text default '') returns void
language plpgsql security definer set search_path = '' as $$
declare
  b record;
  l record;
  v_twin uuid;
begin
  select * into b from public.bills where id = p_bill for update;
  if b.id is null then raise exception 'Unknown bill' using errcode = 'P0001'; end if;
  perform public.require_cashier(b.business_id, b.outlet_id);
  if b.voided_at is not null then raise exception 'Already voided' using errcode = 'P0001', hint = 'state'; end if;
  if char_length(btrim(coalesce(p_reason, ''))) = 0 then raise exception 'Reason required' using errcode = 'P0001', hint = 'reason'; end if;
  update public.bills set voided_at = now(), void_reason = left(p_reason, 80), void_note = left(coalesce(p_note, ''), 200), voided_by = auth.uid()
  where id = p_bill;
  for l in select * from public.order_lines where bill_id = p_bill loop
    select id into v_twin from public.order_lines
    where order_id = l.order_id and bill_id is null and id <> l.id
      and item_id is not distinct from l.item_id and options = l.options and note = l.note and unit_price = l.unit_price
    limit 1;
    if v_twin is not null then
      update public.order_lines set qty = qty + l.qty where id = v_twin;
      delete from public.order_lines where id = l.id;
    else
      update public.order_lines set bill_id = null where id = l.id;
    end if;
  end loop;
end $$;

-- Payment-method list editing (owner/manager).
create function public.set_payment_methods(p_outlet uuid, p_methods jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_business uuid;
begin
  select business_id into v_business from public.outlets where id = p_outlet;
  if v_business is null or not public.has_business_role(v_business, '{owner,manager}') or not public.can_access_outlet(v_business, p_outlet) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if jsonb_typeof(p_methods) <> 'array' or jsonb_array_length(p_methods) > 30
     or exists (select 1 from jsonb_array_elements(p_methods) m
                where jsonb_typeof(m -> 'id') <> 'string' or (m ->> 'id') !~ '^[a-z0-9_-]{1,40}$'
                   or jsonb_typeof(m -> 'on') <> 'boolean'
                   or (m ? 'name' and (jsonb_typeof(m -> 'name') <> 'string' or char_length(m ->> 'name') > 30)))
     or (select count(distinct m ->> 'id') from jsonb_array_elements(p_methods) m) <> jsonb_array_length(p_methods)
     or not exists (select 1 from jsonb_array_elements(p_methods) m where m ->> 'id' = 'cash') then
    raise exception 'Invalid payment methods' using errcode = 'P0001';
  end if;
  update public.outlets set payment_methods = p_methods where id = p_outlet;
end $$;

do $$
declare f text;
begin
  foreach f in array array[
    'remove_order_line(uuid, integer, text, text)', 'cancel_order(uuid, text, text)', 'move_table(uuid, text, uuid, text)',
    'pay_bill(uuid, text, jsonb, text, integer)', 'void_bill(uuid, text, text)', 'set_payment_methods(uuid, jsonb)'] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
revoke execute on function public.require_cashier(uuid, uuid) from public, anon, authenticated;
revoke execute on function public.recalc_order(uuid) from public, anon, authenticated;

-- ===== 20261127000008_settings.sql =====
-- Settings: voucher images, and column-level update rights so settings forms
-- can only change what they are meant to (never business_id, currency, ids).

alter table public.outlets
  add column voucher_paths text[] not null default '{}' check (cardinality(voucher_paths) <= 5);

revoke update on public.outlets from authenticated;
grant update (
  name, timezone, sst_bp, service_charge_bp, cash_rounding,
  company_reg_no, sst_reg_no, address, phone, receipt_footer,
  brand_color, theme, logo_path, cover_path, voucher_paths
) on public.outlets to authenticated;

revoke update on public.businesses from authenticated;
grant update (name, default_locale, billing_currency) on public.businesses to authenticated;

-- ===== 20261128000009_offline.sql =====
-- Offline support: idempotent order creation and payment.
-- The tablet gives each queued action a random client_ref; replaying the same
-- action (after a lost connection, a retry or a double tap) returns the first
-- result instead of creating a second order or receipt.

alter table public.orders add column client_ref uuid;
create unique index orders_client_ref_idx on public.orders (outlet_id, client_ref) where client_ref is not null;
alter table public.bills add column client_ref uuid;
create unique index bills_client_ref_idx on public.bills (outlet_id, client_ref) where client_ref is not null;

create function public.create_order_ref(
  p_client_ref uuid,
  p_outlet uuid,
  p_table uuid,
  p_table_label text,
  p_source text,
  p_customer_name text,
  p_session uuid,
  p_created_by uuid,
  p_lines jsonb
) returns table (order_id uuid, order_no text)
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
  v_no text;
begin
  perform pg_advisory_xact_lock(hashtext(p_outlet::text || p_client_ref::text));
  select o.id, o.order_no into v_id, v_no from public.orders o where o.outlet_id = p_outlet and o.client_ref = p_client_ref;
  if v_id is null then
    select c.order_id, c.order_no into v_id, v_no
    from public.create_order(p_outlet, p_table, p_table_label, p_source, p_customer_name, p_session, p_created_by, p_lines) c;
    update public.orders set client_ref = p_client_ref where id = v_id;
  end if;
  return query select v_id, v_no;
end $$;
revoke execute on function public.create_order_ref(uuid, uuid, uuid, text, text, text, uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.create_order_ref(uuid, uuid, uuid, text, text, text, uuid, uuid, jsonb) to service_role;

-- p_picks items: {"lineId": uuid, "qty": n} or, for orders created offline,
-- {"orderRef": client_ref, "position": n, "qty": n}. p_split marks a split receipt.
create function public.pay_bill_ref(
  p_client_ref uuid,
  p_outlet uuid,
  p_table_label text,
  p_picks jsonb,
  p_split boolean,
  p_method text,
  p_cash_received integer default null
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_bill uuid;
  v_pick jsonb;
  v_line uuid;
  v_resolved jsonb := '[]';
  v_business uuid;
begin
  select business_id into v_business from public.outlets where id = p_outlet;
  if v_business is null then raise exception 'Unknown outlet' using errcode = 'P0001'; end if;
  perform public.require_cashier(v_business, p_outlet);
  perform pg_advisory_xact_lock(hashtext(p_outlet::text || p_client_ref::text));
  select id into v_bill from public.bills where outlet_id = p_outlet and client_ref = p_client_ref;
  if v_bill is not null then
    return v_bill;
  end if;
  if p_picks is not null then
    if jsonb_typeof(p_picks) <> 'array' then raise exception 'Bad picks' using errcode = 'P0001', hint = 'line'; end if;
    for v_pick in select * from jsonb_array_elements(p_picks) loop
      if v_pick ? 'orderRef' then
        select l.id into v_line from public.order_lines l join public.orders o on o.id = l.order_id
        where o.outlet_id = p_outlet and o.client_ref = (v_pick ->> 'orderRef')::uuid
          and l.position = (v_pick ->> 'position')::integer and l.bill_id is null
        order by l.qty desc limit 1;
        if v_line is null then raise exception 'Line not on this bill' using errcode = 'P0001', hint = 'line'; end if;
        v_resolved := v_resolved || jsonb_build_object('lineId', v_line, 'qty', v_pick -> 'qty');
      else
        v_resolved := v_resolved || jsonb_build_array(v_pick);
      end if;
    end loop;
  end if;
  v_bill := public.pay_bill(p_outlet, p_table_label, case when p_picks is null then null else v_resolved end, p_method, p_cash_received);
  update public.bills set client_ref = p_client_ref, split = coalesce(p_split, p_picks is not null) where id = v_bill;
  return v_bill;
end $$;
revoke execute on function public.pay_bill_ref(uuid, uuid, text, jsonb, boolean, text, integer) from public, anon;
grant execute on function public.pay_bill_ref(uuid, uuid, text, jsonb, boolean, text, integer) to authenticated;

-- ===== 20261129000010_manager_pin.sql =====
-- Manager PIN: cashiers and waiters need an owner's or manager's PIN to
-- remove items, cancel orders and void receipts. Owners and managers act on
-- their own authority. PINs are stored as salted SHA-256 hashes; 5 wrong
-- tries lock PIN entry for that cashier for 10 minutes.

alter table public.business_members
  add column pin_salt text,
  add column pin_hash text;

-- Members can read the staff list but must never see PIN hashes.
revoke select on public.business_members from authenticated;
grant select (business_id, user_id, role, outlet_ids, created_at) on public.business_members to authenticated;

create table public.pin_attempts (
  id bigint generated always as identity primary key,
  business_id uuid not null references public.businesses (id) on delete cascade,
  user_id uuid not null,
  ok boolean not null,
  at timestamptz not null default now()
);
create index pin_attempts_recent_idx on public.pin_attempts (business_id, user_id, at desc);
alter table public.pin_attempts enable row level security;
revoke all on public.pin_attempts from anon, authenticated;

alter table public.order_line_removals add column approved_by uuid references auth.users (id);
alter table public.orders add column cancel_approved_by uuid references auth.users (id);
alter table public.bills add column void_approved_by uuid references auth.users (id);

create function public.pin_digest(p_salt text, p_pin text) returns text
language sql immutable set search_path = '' as $$
  select encode(sha256(convert_to(p_salt || ':' || p_pin, 'UTF8')), 'hex');
$$;

-- Owners and managers set their own PIN.
create function public.set_my_pin(p_business uuid, p_pin text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_salt text := replace(gen_random_uuid()::text, '-', '');
begin
  if not public.has_business_role(p_business, '{owner,manager}') then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if p_pin is null or p_pin !~ '^[0-9]{4,6}$' then
    raise exception 'PIN must be 4 to 6 digits' using errcode = 'P0001', hint = 'pinFormat';
  end if;
  update public.business_members set pin_salt = v_salt, pin_hash = public.pin_digest(v_salt, p_pin)
  where business_id = p_business and user_id = auth.uid();
end $$;

create function public.my_pin_status(p_business uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'mine', exists (select 1 from public.business_members where business_id = p_business and user_id = auth.uid() and pin_hash is not null),
    'anyManager', exists (select 1 from public.business_members where business_id = p_business and role in ('owner', 'manager') and pin_hash is not null)
  )
  where public.is_business_member(p_business);
$$;

-- Who approves this action: the caller if owner/manager, otherwise the
-- owner/manager whose PIN was entered, or null for a wrong PIN.
-- Missing PIN, lockout and "no manager PIN yet" raise with a hint the app translates.
create function public.approve_action(p_business uuid, p_pin text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_approver uuid;
begin
  if public.has_business_role(p_business, '{owner,manager}') then
    return v_uid;
  end if;
  if p_pin is null or p_pin = '' then
    raise exception 'Manager PIN required' using errcode = 'P0001', hint = 'pinRequired';
  end if;
  if (select count(*) from public.pin_attempts
      where business_id = p_business and user_id = v_uid and not ok and at > now() - interval '10 minutes') >= 5 then
    raise exception 'Too many wrong PINs' using errcode = 'P0001', hint = 'pinLocked';
  end if;
  if not exists (select 1 from public.business_members where business_id = p_business and role in ('owner', 'manager') and pin_hash is not null) then
    raise exception 'No manager PIN set' using errcode = 'P0001', hint = 'noManagerPin';
  end if;
  select user_id into v_approver from public.business_members
  where business_id = p_business and role in ('owner', 'manager') and pin_hash = public.pin_digest(pin_salt, p_pin)
  limit 1;
  -- Wrong PIN returns null instead of raising, so this attempt row is kept
  -- (a raise would roll it back and make the lockout useless).
  insert into public.pin_attempts (business_id, user_id, ok) values (p_business, v_uid, v_approver is not null);
  return v_approver;
end $$;

-- ---------------------------------------------------------------------------
-- Replace the actions with PIN-aware versions (drop the old signatures so
-- they can't be called without approval).
-- ---------------------------------------------------------------------------
drop function public.remove_order_line(uuid, integer, text, text);
drop function public.cancel_order(uuid, text, text);
drop function public.void_bill(uuid, text, text);

create function public.remove_order_line(p_line uuid, p_qty integer, p_reason text, p_note text default '', p_pin text default null) returns text
language plpgsql security definer set search_path = '' as $$
declare
  l record;
  v_approver uuid;
begin
  select ol.*, o.cancelled_at into l from public.order_lines ol join public.orders o on o.id = ol.order_id where ol.id = p_line for update of ol;
  if l.id is null then raise exception 'Unknown line' using errcode = 'P0001'; end if;
  perform public.require_cashier(l.business_id, l.outlet_id);
  if l.bill_id is not null or l.cancelled_at is not null then raise exception 'Line is already paid or cancelled' using errcode = 'P0001', hint = 'state'; end if;
  if p_qty is null or p_qty < 1 or p_qty > l.qty then raise exception 'Bad quantity' using errcode = 'P0001'; end if;
  if char_length(btrim(coalesce(p_reason, ''))) = 0 then raise exception 'Reason required' using errcode = 'P0001', hint = 'reason'; end if;
  v_approver := public.approve_action(l.business_id, p_pin);
  if v_approver is null then return 'pinWrong'; end if;
  insert into public.order_line_removals (business_id, outlet_id, order_id, name, unit_price, qty, reason, note, removed_by, approved_by)
  values (l.business_id, l.outlet_id, l.order_id, l.name, l.unit_price, p_qty, left(p_reason, 80), left(coalesce(p_note, ''), 200), auth.uid(), v_approver);
  if p_qty = l.qty then delete from public.order_lines where id = p_line;
  else update public.order_lines set qty = qty - p_qty where id = p_line; end if;
  perform public.recalc_order(l.order_id);
  if not exists (select 1 from public.order_lines where order_id = l.order_id) then
    update public.orders set cancelled_at = now(), cancel_reason = left(p_reason, 80), cancel_note = left(coalesce(p_note, ''), 200),
      cancelled_by = auth.uid(), cancel_approved_by = v_approver
    where id = l.order_id;
  end if;
  return null;
end $$;

create function public.cancel_order(p_order uuid, p_reason text, p_note text default '', p_pin text default null) returns text
language plpgsql security definer set search_path = '' as $$
declare
  o record;
  v_approver uuid;
begin
  select * into o from public.orders where id = p_order for update;
  if o.id is null then raise exception 'Unknown order' using errcode = 'P0001'; end if;
  perform public.require_cashier(o.business_id, o.outlet_id);
  if o.cancelled_at is not null then raise exception 'Already cancelled' using errcode = 'P0001', hint = 'state'; end if;
  if exists (select 1 from public.order_lines where order_id = p_order and bill_id is not null) then
    raise exception 'Part of this order is paid' using errcode = 'P0001', hint = 'paid';
  end if;
  if char_length(btrim(coalesce(p_reason, ''))) = 0 then raise exception 'Reason required' using errcode = 'P0001', hint = 'reason'; end if;
  v_approver := public.approve_action(o.business_id, p_pin);
  if v_approver is null then return 'pinWrong'; end if;
  update public.orders set cancelled_at = now(), cancel_reason = left(p_reason, 80), cancel_note = left(coalesce(p_note, ''), 200),
    cancelled_by = auth.uid(), cancel_approved_by = v_approver
  where id = p_order;
  return null;
end $$;

create function public.void_bill(p_bill uuid, p_reason text, p_note text default '', p_pin text default null) returns text
language plpgsql security definer set search_path = '' as $$
declare
  b record;
  l record;
  v_twin uuid;
  v_approver uuid;
begin
  select * into b from public.bills where id = p_bill for update;
  if b.id is null then raise exception 'Unknown bill' using errcode = 'P0001'; end if;
  perform public.require_cashier(b.business_id, b.outlet_id);
  if b.voided_at is not null then raise exception 'Already voided' using errcode = 'P0001', hint = 'state'; end if;
  if char_length(btrim(coalesce(p_reason, ''))) = 0 then raise exception 'Reason required' using errcode = 'P0001', hint = 'reason'; end if;
  v_approver := public.approve_action(b.business_id, p_pin);
  if v_approver is null then return 'pinWrong'; end if;
  update public.bills set voided_at = now(), void_reason = left(p_reason, 80), void_note = left(coalesce(p_note, ''), 200),
    voided_by = auth.uid(), void_approved_by = v_approver
  where id = p_bill;
  for l in select * from public.order_lines where bill_id = p_bill loop
    select id into v_twin from public.order_lines
    where order_id = l.order_id and bill_id is null and id <> l.id
      and item_id is not distinct from l.item_id and options = l.options and note = l.note and unit_price = l.unit_price
    limit 1;
    if v_twin is not null then
      update public.order_lines set qty = qty + l.qty where id = v_twin;
      delete from public.order_lines where id = l.id;
    else
      update public.order_lines set bill_id = null where id = l.id;
    end if;
  end loop;
  return null;
end $$;

do $$
declare f text;
begin
  foreach f in array array[
    'remove_order_line(uuid, integer, text, text, text)', 'cancel_order(uuid, text, text, text)', 'void_bill(uuid, text, text, text)',
    'set_my_pin(uuid, text)', 'my_pin_status(uuid)'] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
revoke execute on function public.approve_action(uuid, text) from public, anon, authenticated;
revoke execute on function public.pin_digest(text, text) from public, anon, authenticated;

-- ===== 20261130000011_shifts.sql =====
-- Shifts: opening cash, cash in/out during the shift, and the end-of-day
-- count. Expected cash = opening + cash sales + cash in - cash out, all in
-- minor units and computed here (never trusted from the browser).

create table public.shifts (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  outlet_id uuid not null references public.outlets (id) on delete cascade,
  opened_by uuid references auth.users (id),
  opened_at timestamptz not null default now(),
  opening_cash integer not null check (opening_cash between 0 and 100000000),
  closed_by uuid references auth.users (id),
  closed_at timestamptz,
  -- Filled in at close; the figures the report shows from then on.
  cash_sales integer,
  cash_in integer,
  cash_out integer,
  expected_cash integer,
  counted_cash integer check (counted_cash is null or counted_cash between 0 and 100000000),
  close_note text check (char_length(close_note) <= 300)
);
-- At most one open shift per outlet.
create unique index shifts_one_open_idx on public.shifts (outlet_id) where closed_at is null;
create index shifts_outlet_idx on public.shifts (outlet_id, opened_at desc);

create table public.cash_movements (
  id uuid primary key default gen_random_uuid(),
  shift_id uuid not null references public.shifts (id) on delete cascade,
  business_id uuid not null references public.businesses (id) on delete cascade,
  outlet_id uuid not null references public.outlets (id) on delete cascade,
  kind text not null check (kind in ('in', 'out')),
  amount integer not null check (amount between 1 and 100000000),
  reason text not null check (char_length(btrim(reason)) between 1 and 120),
  created_by uuid references auth.users (id),
  created_at timestamptz not null default now()
);
create index cash_movements_shift_idx on public.cash_movements (shift_id);

alter table public.shifts enable row level security;
alter table public.cash_movements enable row level security;
create policy shifts_select on public.shifts for select to authenticated
  using (public.can_access_outlet(business_id, outlet_id));
create policy cash_movements_select on public.cash_movements for select to authenticated
  using (public.can_access_outlet(business_id, outlet_id));
revoke all on public.shifts, public.cash_movements from anon;
grant select on public.shifts, public.cash_movements to authenticated;

-- Live or final figures for one shift.
create function public.shift_summary(p_shift uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  s record;
  v_until timestamptz;
  v_cash_sales integer;
  v_in integer;
  v_out integer;
  v_methods jsonb;
  v_receipts integer;
  v_voids integer;
begin
  select * into s from public.shifts where id = p_shift;
  if s.id is null or not public.can_access_outlet(s.business_id, s.outlet_id) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  v_until := coalesce(s.closed_at, now());
  select coalesce(sum(total) filter (where is_cash), 0), count(*)
    into v_cash_sales, v_receipts
    from public.bills where outlet_id = s.outlet_id and voided_at is null and paid_at >= s.opened_at and paid_at <= v_until;
  select count(*) into v_voids from public.bills
    where outlet_id = s.outlet_id and voided_at is not null and voided_at >= s.opened_at and voided_at <= v_until;
  select coalesce(sum(amount) filter (where kind = 'in'), 0), coalesce(sum(amount) filter (where kind = 'out'), 0)
    into v_in, v_out from public.cash_movements where shift_id = p_shift;
  select coalesce(jsonb_agg(jsonb_build_object('methodId', method_id, 'methodName', method_name, 'total', t, 'count', c) order by t desc), '[]')
    into v_methods
    from (select method_id, max(method_name) as method_name, sum(total) as t, count(*) as c
          from public.bills where outlet_id = s.outlet_id and voided_at is null and paid_at >= s.opened_at and paid_at <= v_until
          group by method_id) m;
  return jsonb_build_object(
    'id', s.id,
    'openedAt', s.opened_at,
    'closedAt', s.closed_at,
    'openingCash', s.opening_cash,
    -- A closed shift reports what was recorded at close.
    'cashSales', coalesce(s.cash_sales, v_cash_sales),
    'cashIn', coalesce(s.cash_in, v_in),
    'cashOut', coalesce(s.cash_out, v_out),
    'expectedCash', coalesce(s.expected_cash, s.opening_cash + v_cash_sales + v_in - v_out),
    'countedCash', s.counted_cash,
    'difference', case when s.counted_cash is null then null else s.counted_cash - s.expected_cash end,
    'methods', v_methods,
    'receipts', v_receipts,
    'voids', v_voids,
    'closeNote', s.close_note
  );
end $$;

create function public.open_shift(p_outlet uuid, p_opening_cash integer) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_business uuid;
  v_id uuid;
begin
  select business_id into v_business from public.outlets where id = p_outlet;
  if v_business is null then raise exception 'Unknown outlet' using errcode = 'P0001'; end if;
  perform public.require_cashier(v_business, p_outlet);
  if p_opening_cash is null or p_opening_cash < 0 then raise exception 'Bad amount' using errcode = 'P0001', hint = 'amount'; end if;
  if exists (select 1 from public.shifts where outlet_id = p_outlet and closed_at is null) then
    raise exception 'A shift is already open' using errcode = 'P0001', hint = 'shiftOpen';
  end if;
  insert into public.shifts (business_id, outlet_id, opened_by, opening_cash) values (v_business, p_outlet, auth.uid(), p_opening_cash)
  returning id into v_id;
  return v_id;
end $$;

create function public.add_cash_movement(p_shift uuid, p_kind text, p_amount integer, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  s record;
begin
  select * into s from public.shifts where id = p_shift for update;
  if s.id is null then raise exception 'Unknown shift' using errcode = 'P0001'; end if;
  perform public.require_cashier(s.business_id, s.outlet_id);
  if s.closed_at is not null then raise exception 'Shift is closed' using errcode = 'P0001', hint = 'shiftClosed'; end if;
  if p_kind not in ('in', 'out') or p_amount is null or p_amount < 1 then raise exception 'Bad amount' using errcode = 'P0001', hint = 'amount'; end if;
  if char_length(btrim(coalesce(p_reason, ''))) = 0 then raise exception 'Reason required' using errcode = 'P0001', hint = 'reason'; end if;
  insert into public.cash_movements (shift_id, business_id, outlet_id, kind, amount, reason, created_by)
  values (p_shift, s.business_id, s.outlet_id, p_kind, p_amount, left(btrim(p_reason), 120), auth.uid());
end $$;

create function public.close_shift(p_shift uuid, p_counted integer, p_note text default '') returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  s record;
  v_sum jsonb;
begin
  select * into s from public.shifts where id = p_shift for update;
  if s.id is null then raise exception 'Unknown shift' using errcode = 'P0001'; end if;
  perform public.require_cashier(s.business_id, s.outlet_id);
  if s.closed_at is not null then raise exception 'Shift is closed' using errcode = 'P0001', hint = 'shiftClosed'; end if;
  if p_counted is null or p_counted < 0 then raise exception 'Bad amount' using errcode = 'P0001', hint = 'amount'; end if;
  -- Freeze the time first so the figures and the close time agree.
  update public.shifts set closed_at = now() where id = p_shift;
  v_sum := public.shift_summary(p_shift);
  update public.shifts set
    closed_by = auth.uid(),
    cash_sales = (v_sum ->> 'cashSales')::integer,
    cash_in = (v_sum ->> 'cashIn')::integer,
    cash_out = (v_sum ->> 'cashOut')::integer,
    expected_cash = (v_sum ->> 'expectedCash')::integer,
    counted_cash = p_counted,
    close_note = nullif(left(btrim(coalesce(p_note, '')), 300), '')
  where id = p_shift;
  return public.shift_summary(p_shift);
end $$;

do $$
declare f text;
begin
  foreach f in array array['shift_summary(uuid)', 'open_shift(uuid, integer)', 'add_cash_movement(uuid, text, integer, text)', 'close_shift(uuid, integer, text)'] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

-- ===== 20261201000012_table_calls.sql =====
-- Table calls: customers tap "Call waiter" or "Request bill" on the QR page;
-- the cashier screen shows them until staff mark them done.

create table public.table_calls (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  outlet_id uuid not null references public.outlets (id) on delete cascade,
  table_id uuid not null references public.dining_tables (id) on delete cascade,
  table_label text not null,
  kind text not null check (kind in ('waiter', 'bill')),
  created_at timestamptz not null default now(),
  done_at timestamptz,
  done_by uuid references auth.users (id)
);
-- One waiting call of each kind per table: tapping again doesn't stack up.
create unique index table_calls_one_open_idx on public.table_calls (table_id, kind) where done_at is null;
create index table_calls_outlet_idx on public.table_calls (outlet_id, created_at desc);

alter table public.table_calls enable row level security;
create policy table_calls_select on public.table_calls for select to authenticated
  using (public.can_access_outlet(business_id, outlet_id));
revoke all on public.table_calls from anon;
grant select on public.table_calls to authenticated;

-- Called by the server for the public QR page (service role only).
-- Returns the waiting call (new or existing) so the page can show it.
create function public.call_table(p_table uuid, p_kind text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  t record;
  v_id uuid;
begin
  if p_kind not in ('waiter', 'bill') then raise exception 'Bad kind' using errcode = 'P0001', hint = 'kind'; end if;
  select d.id, d.label, d.outlet_id, o.business_id into t
    from public.dining_tables d join public.outlets o on o.id = d.outlet_id where d.id = p_table;
  if t.id is null then raise exception 'Unknown table' using errcode = 'P0001'; end if;
  select id into v_id from public.table_calls where table_id = p_table and kind = p_kind and done_at is null;
  if v_id is not null then return v_id; end if;
  if (select count(*) from public.table_calls where table_id = p_table and created_at > now() - interval '1 hour') >= 20 then
    raise exception 'Too many calls' using errcode = 'P0001', hint = 'rate';
  end if;
  insert into public.table_calls (business_id, outlet_id, table_id, table_label, kind)
  values (t.business_id, t.outlet_id, p_table, t.label, p_kind)
  on conflict (table_id, kind) where done_at is null do nothing
  returning id into v_id;
  return coalesce(v_id, (select id from public.table_calls where table_id = p_table and kind = p_kind and done_at is null));
end $$;

-- Staff mark a call as handled (any till role).
create function public.finish_table_call(p_call uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  c record;
begin
  select * into c from public.table_calls where id = p_call for update;
  if c.id is null then raise exception 'Unknown call' using errcode = 'P0001'; end if;
  perform public.require_cashier(c.business_id, c.outlet_id);
  if c.done_at is null then
    update public.table_calls set done_at = now(), done_by = auth.uid() where id = p_call;
  end if;
end $$;

revoke execute on function public.call_table(uuid, text) from public, anon, authenticated;
grant execute on function public.call_table(uuid, text) to service_role;
revoke execute on function public.finish_table_call(uuid) from public, anon;
grant execute on function public.finish_table_call(uuid) to authenticated;

-- ===== 20261202000013_equal_split.sql =====
-- Split a table's bill equally between 2–20 people. Each person gets their
-- own receipt (share k of n) with their own payment method. The order lines
-- belong to share 1; the other shares carry the same item list for printing
-- only (reports count items once: share_no is null or 1). Voiding any share
-- voids the whole group and puts the items back on the table.
-- Share maths mirrors splitEqually() in src/modules/money/split.ts.

alter table public.bills
  add column share_group uuid,
  add column share_no integer check (share_no between 1 and 20),
  add column share_count integer check (share_count between 2 and 20);
create index bills_share_group_idx on public.bills (share_group) where share_group is not null;

-- Part i (1-based) of amount split n ways; spare sen start at part p_start+1 (0-based start) and wrap.
create function public.even_part(p_amount integer, p_n integer, p_start integer, p_i integer) returns integer
language sql immutable set search_path = '' as $$
  select p_amount / p_n + case when ((p_i - 1 - p_start) % p_n + p_n) % p_n < p_amount % p_n then 1 else 0 end
$$;

create function public.pay_bill_equal(
  p_client_ref uuid,
  p_outlet uuid,
  p_table_label text,
  p_methods text[]
) returns uuid[]
language plpgsql security definer set search_path = '' as $$
declare
  v_outlet record;
  v_n integer := coalesce(array_length(p_methods, 1), 0);
  v_method jsonb;
  v_is_cash boolean;
  v_group uuid := gen_random_uuid();
  v_ids uuid[] := '{}';
  v_first uuid;
  v_bill uuid;
  v_sub integer;
  v_whole public.bill_totals;
  v_s integer; v_c integer; v_t integer; v_before integer; v_total integer;
  v_items jsonb;
  v_order_nos text[];
  v_day text;
begin
  select * into v_outlet from public.outlets where id = p_outlet;
  if v_outlet.id is null then raise exception 'Unknown outlet' using errcode = 'P0001'; end if;
  perform public.require_cashier(v_outlet.business_id, p_outlet);
  perform pg_advisory_xact_lock(hashtext(p_outlet::text || p_client_ref::text));
  -- Replayed request: return the shares made the first time.
  select share_group into v_group from public.bills where outlet_id = p_outlet and client_ref = p_client_ref;
  if found then
    return (select array_agg(id order by share_no) from public.bills where share_group = v_group);
  end if;
  v_group := gen_random_uuid();
  if v_n < 2 or v_n > 20 then raise exception 'Split between 2 and 20 people' using errcode = 'P0001', hint = 'shares'; end if;
  for i in 1..v_n loop
    if not exists (select 1 from jsonb_array_elements(v_outlet.payment_methods) m where m ->> 'id' = p_methods[i] and (m ->> 'on')::boolean) then
      raise exception 'Payment method not available' using errcode = 'P0001', hint = 'method';
    end if;
  end loop;

  perform 1 from public.order_lines l join public.orders o on o.id = l.order_id
  where o.outlet_id = p_outlet and o.table_label = p_table_label and o.cancelled_at is null and l.bill_id is null
  for update of l;

  v_day := to_char(now() at time zone v_outlet.timezone, 'YYMMDD');
  for i in 1..v_n loop
    select m into v_method from jsonb_array_elements(v_outlet.payment_methods) m where m ->> 'id' = p_methods[i];
    v_is_cash := coalesce((v_method ->> 'cash')::boolean, false);
    v_bill := gen_random_uuid();
    insert into public.bills (id, business_id, outlet_id, receipt_no, table_label, split, method_id, method_name, is_cash, currency,
      service_bp, sst_bp, subtotal, service_charge, sst, rounding, total, order_nos, items, paid_by, share_group, share_no, share_count, client_ref)
    values (v_bill, v_outlet.business_id, p_outlet, v_day || '-' || lpad(public.next_daily_number(p_outlet, 'receipt')::text, 3, '0'),
      p_table_label, true, p_methods[i], coalesce(v_method ->> 'name', ''), v_is_cash, v_outlet.currency,
      v_outlet.service_charge_bp, v_outlet.sst_bp, 0, 0, 0, 0, 0, '{}', '[]', auth.uid(), v_group, i, v_n,
      case when i = 1 then p_client_ref end);
    v_ids := v_ids || v_bill;
    if i = 1 then
      v_first := v_bill;
      update public.order_lines l set bill_id = v_bill
      from public.orders o
      where o.id = l.order_id and o.outlet_id = p_outlet and o.table_label = p_table_label and o.cancelled_at is null and l.bill_id is null;
      if not exists (select 1 from public.order_lines where bill_id = v_bill) then
        raise exception 'Nothing to pay' using errcode = 'P0001', hint = 'empty';
      end if;
      select coalesce(sum(unit_price * qty), 0) into v_sub from public.order_lines where bill_id = v_bill;
      v_whole := public.calc_totals(v_sub, v_outlet.service_charge_bp, v_outlet.sst_bp, v_outlet.cash_rounding, v_outlet.currency, false);
      select array_agg(distinct o.order_no order by o.order_no) into v_order_nos
        from public.order_lines l join public.orders o on o.id = l.order_id where l.bill_id = v_bill;
      select coalesce(jsonb_agg(jsonb_build_object('name', g.name, 'name_zh', g.name_zh, 'options', g.options, 'unitPrice', g.unit_price, 'qty', g.qty) order by g.first_pos), '[]')
        into v_items
        from (select l.name, l.name_zh, l.options, l.unit_price, sum(l.qty) as qty, min(o.created_at::text || lpad(l.position::text, 4, '0')) as first_pos
              from public.order_lines l join public.orders o on o.id = l.order_id
              where l.bill_id = v_bill group by l.item_id, l.name, l.name_zh, l.options, l.unit_price) g;
    end if;
    v_s := public.even_part(v_whole.subtotal, v_n, 0, i);
    v_c := public.even_part(v_whole.service_charge, v_n, v_whole.subtotal % v_n, i);
    v_t := public.even_part(v_whole.sst, v_n, (v_whole.subtotal + v_whole.service_charge) % v_n, i);
    v_before := v_s + v_c + v_t;
    v_total := case when v_is_cash and v_outlet.cash_rounding
      then public.round_cash(v_before, case v_outlet.currency when 'MYR' then 5 else 1 end) else v_before end;
    update public.bills set subtotal = v_s, service_charge = v_c, sst = v_t, rounding = v_total - v_before, total = v_total,
      order_nos = v_order_nos, items = v_items
    where id = v_bill;
  end loop;
  return v_ids;
end $$;
revoke execute on function public.pay_bill_equal(uuid, uuid, text, text[]) from public, anon;
grant execute on function public.pay_bill_equal(uuid, uuid, text, text[]) to authenticated;
revoke execute on function public.even_part(integer, integer, integer, integer) from public, anon;

-- Void: an equal-split share takes its whole group with it.
create or replace function public.void_bill(p_bill uuid, p_reason text, p_note text default '', p_pin text default null) returns text
language plpgsql security definer set search_path = '' as $$
declare
  b record;
  l record;
  v_twin uuid;
  v_approver uuid;
  v_ids uuid[];
begin
  select * into b from public.bills where id = p_bill for update;
  if b.id is null then raise exception 'Unknown bill' using errcode = 'P0001'; end if;
  perform public.require_cashier(b.business_id, b.outlet_id);
  if b.voided_at is not null then raise exception 'Already voided' using errcode = 'P0001', hint = 'state'; end if;
  if char_length(btrim(coalesce(p_reason, ''))) = 0 then raise exception 'Reason required' using errcode = 'P0001', hint = 'reason'; end if;
  v_approver := public.approve_action(b.business_id, p_pin);
  if v_approver is null then return 'pinWrong'; end if;
  v_ids := case when b.share_group is null then array[p_bill]
    else (select array_agg(id) from public.bills where share_group = b.share_group and voided_at is null) end;
  update public.bills set voided_at = now(), void_reason = left(p_reason, 80), void_note = left(coalesce(p_note, ''), 200),
    voided_by = auth.uid(), void_approved_by = v_approver
  where id = any (v_ids);
  for l in select * from public.order_lines where bill_id = any (v_ids) loop
    select id into v_twin from public.order_lines
    where order_id = l.order_id and bill_id is null and id <> l.id
      and item_id is not distinct from l.item_id and options = l.options and note = l.note and unit_price = l.unit_price
    limit 1;
    if v_twin is not null then
      update public.order_lines set qty = qty + l.qty where id = v_twin;
      delete from public.order_lines where id = l.id;
    else
      update public.order_lines set bill_id = null where id = l.id;
    end if;
  end loop;
  return null;
end $$;

-- ===== 20261203000014_station_status.sql =====
-- Kitchen routing: each kitchen screen (station) moves its own part of an
-- order. The bar marking drinks "Ready" no longer moves the food along.
-- The order's own status (seen by the customer and the cashier) is the
-- slowest station that has lines of the order: it is Ready only when every
-- station is Ready, and Served when every station is Served.
-- Stations count when they were online in the last day (a spare tablet left
-- in a drawer does not hold orders back).

create table public.kitchen_ticket_states (
  order_id uuid not null references public.orders (id) on delete cascade,
  screen_id uuid not null references public.kitchen_screens (id) on delete cascade,
  status public.order_status not null,
  changed_at timestamptz not null default now(),
  primary key (order_id, screen_id)
);
alter table public.kitchen_ticket_states enable row level security;
-- Read and written only by the server for paired screens (service role).
revoke all on public.kitchen_ticket_states from anon, authenticated;

-- Does this screen show any line of the order?
create function public.screen_has_lines(p_screen uuid, p_order uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.kitchen_screens s join public.order_lines l on l.order_id = p_order
    where s.id = p_screen and (s.category_ids is null or l.category_id = any (s.category_ids))
  )
$$;

-- Recompute the order's status from its stations.
create function public.recalc_order_status(p_order uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  o record;
  v_status public.order_status;
begin
  select id, outlet_id, status into o from public.orders where id = p_order and cancelled_at is null;
  if o.id is null then return; end if;
  select min(coalesce(st.status, 'new'::public.order_status)) into v_status
  from public.kitchen_screens s
  left join public.kitchen_ticket_states st on st.screen_id = s.id and st.order_id = p_order
  where s.outlet_id = o.outlet_id
    and (st.status is not null or s.last_seen_at > now() - interval '1 day')
    and public.screen_has_lines(s.id, p_order);
  if v_status is not null and v_status <> o.status then
    update public.orders set status = v_status, status_changed_at = now() where id = p_order;
  end if;
end $$;

-- A paired screen moves its part of an order (server only, after checking the screen's token).
create function public.move_station_ticket(p_screen uuid, p_order uuid, p_status public.order_status) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (
    select 1 from public.orders o join public.kitchen_screens s on s.outlet_id = o.outlet_id
    where o.id = p_order and s.id = p_screen and o.cancelled_at is null
  ) then
    return false;
  end if;
  insert into public.kitchen_ticket_states (order_id, screen_id, status) values (p_order, p_screen, p_status)
  on conflict (order_id, screen_id) do update set status = excluded.status, changed_at = now();
  perform public.recalc_order_status(p_order);
  return true;
end $$;

-- Staff changing an order's status directly (e.g. from a staff login) moves every station with it.
create or replace function public.set_order_status(p_order uuid, p_status public.order_status) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_business uuid;
  v_outlet uuid;
begin
  select business_id, outlet_id into v_business, v_outlet from public.orders where id = p_order and cancelled_at is null;
  if v_business is null or not public.can_access_outlet(v_business, v_outlet) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  update public.orders set status = p_status, status_changed_at = now() where id = p_order and status <> p_status;
  update public.kitchen_ticket_states set status = p_status, changed_at = now() where order_id = p_order;
end $$;

revoke execute on function public.screen_has_lines(uuid, uuid) from public, anon, authenticated;
revoke execute on function public.recalc_order_status(uuid) from public, anon, authenticated;
revoke execute on function public.move_station_ticket(uuid, uuid, public.order_status) from public, anon, authenticated;
grant execute on function public.move_station_ticket(uuid, uuid, public.order_status) to service_role;

-- ===== 20261204000015_features.sql =====
-- Optional features per outlet (Settings → Features). Missing keys mean "on"
-- (see src/modules/features/features.ts).
alter table public.outlets
  add column features jsonb not null default '{}' check (jsonb_typeof(features) = 'object');
grant update (features) on public.outlets to authenticated;

-- ===== 20261205000016_members.sql =====
-- Members (CRM): customers join with their phone number, name, optional
-- birthday and their own PIN. Members belong to the business (all outlets).
-- Points (RM1 = N points) and an optional stamp card are earned when the
-- cashier attaches the member to a payment. Vouchers (% off or RM off) come
-- from swapping points, birthdays, joining, the stamp card, or the owner.
-- Discount comes off the subtotal, before service charge and SST; mirrored by
-- discountFor()/calcTotals() in src/modules/money.

create table public.loyalty_settings (
  business_id uuid primary key references public.businesses (id) on delete cascade,
  points_on boolean not null default true,
  -- Points per RM1 (or USD1) paid.
  points_per_unit integer not null default 1 check (points_per_unit between 1 and 100),
  stamps_on boolean not null default false,
  stamps_needed integer not null default 10 check (stamps_needed between 2 and 50),
  updated_at timestamptz not null default now()
);

create table public.members (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  -- E.164 without spaces, e.g. +60123456789.
  phone text not null check (phone ~ '^\+[1-9][0-9]{7,14}$'),
  name text not null check (char_length(btrim(name)) between 1 and 60),
  birthday date,
  pin_hash text not null,
  pin_fails integer not null default 0,
  pin_locked_until timestamptz,
  marketing_ok boolean not null default false,
  points integer not null default 0 check (points >= 0),
  stamps integer not null default 0 check (stamps >= 0),
  visits integer not null default 0,
  last_visit_at timestamptz,
  joined_outlet_id uuid references public.outlets (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (business_id, phone)
);
create index members_business_idx on public.members (business_id, created_at desc);

create table public.vouchers (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 60),
  -- percent: value in basis points (1000 = 10%); amount: value in sen/cents.
  kind text not null check (kind in ('percent', 'amount')),
  value integer not null check (value > 0),
  min_spend integer not null default 0 check (min_spend >= 0),
  -- How members get it.
  source text not null check (source in ('points', 'birthday', 'welcome', 'stamps', 'manual')),
  points_cost integer check (points_cost is null or points_cost between 1 and 1000000),
  valid_days integer not null default 30 check (valid_days between 1 and 366),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  check (kind <> 'percent' or value <= 10000),
  check (source <> 'points' or points_cost is not null)
);
create index vouchers_business_idx on public.vouchers (business_id);

create table public.member_vouchers (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  member_id uuid not null references public.members (id) on delete cascade,
  voucher_id uuid not null references public.vouchers (id) on delete cascade,
  -- Shown as text and as a QR code; the cashier scans or types it.
  code text not null unique check (code ~ '^[A-HJ-NP-Z2-9]{8}$'),
  issued_at timestamptz not null default now(),
  expires_at timestamptz not null,
  used_at timestamptz,
  used_bill_id uuid references public.bills (id) on delete set null,
  issued_by uuid references auth.users (id)
);
create index member_vouchers_member_idx on public.member_vouchers (member_id, issued_at desc);

create table public.member_ledger (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  member_id uuid not null references public.members (id) on delete cascade,
  outlet_id uuid references public.outlets (id) on delete set null,
  bill_id uuid references public.bills (id) on delete set null,
  points integer not null default 0,
  stamps integer not null default 0,
  reason text not null check (reason in ('earn', 'redeem', 'void', 'adjust', 'stamp_reward')),
  note text check (char_length(note) <= 200),
  created_by uuid references auth.users (id),
  created_at timestamptz not null default now()
);
create index member_ledger_member_idx on public.member_ledger (member_id, created_at desc);

alter table public.bills
  add column discount integer not null default 0 check (discount >= 0),
  add column voucher_name text,
  add column member_id uuid references public.members (id) on delete set null,
  add column member_voucher_id uuid references public.member_vouchers (id) on delete set null,
  add column points_earned integer not null default 0,
  add column stamps_earned integer not null default 0;

-- RLS: staff of the business can read; changes go through the functions below
-- (owners/managers edit settings and voucher templates directly).
alter table public.loyalty_settings enable row level security;
alter table public.members enable row level security;
alter table public.vouchers enable row level security;
alter table public.member_vouchers enable row level security;
alter table public.member_ledger enable row level security;

create policy loyalty_select on public.loyalty_settings for select to authenticated
  using (public.has_business_role(business_id, '{owner,manager,cashier,waiter,kitchen}'));
create policy loyalty_write on public.loyalty_settings for all to authenticated
  using (public.has_business_role(business_id, '{owner,manager}'))
  with check (public.has_business_role(business_id, '{owner,manager}'));
create policy members_select on public.members for select to authenticated
  using (public.has_business_role(business_id, '{owner,manager,cashier,waiter}'));
create policy vouchers_select on public.vouchers for select to authenticated
  using (public.has_business_role(business_id, '{owner,manager,cashier,waiter}'));
create policy vouchers_write on public.vouchers for all to authenticated
  using (public.has_business_role(business_id, '{owner,manager}'))
  with check (public.has_business_role(business_id, '{owner,manager}'));
create policy member_vouchers_select on public.member_vouchers for select to authenticated
  using (public.has_business_role(business_id, '{owner,manager,cashier,waiter}'));
create policy member_ledger_select on public.member_ledger for select to authenticated
  using (public.has_business_role(business_id, '{owner,manager,cashier,waiter}'));

revoke all on public.loyalty_settings, public.members, public.vouchers, public.member_vouchers, public.member_ledger from anon, authenticated;
grant select, insert, update on public.loyalty_settings to authenticated;
-- Staff never see PIN hashes.
grant select (id, business_id, phone, name, birthday, marketing_ok, points, stamps, visits, last_visit_at, joined_outlet_id, created_at)
  on public.members to authenticated;
grant select, insert, update, delete on public.vouchers to authenticated;
grant select on public.member_vouchers, public.member_ledger to authenticated;

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------
create function public.new_voucher_code() returns text
language plpgsql volatile set search_path = '' as $$
declare
  alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  v text;
begin
  loop
    v := '';
    for i in 1..8 loop
      v := v || substr(alphabet, 1 + floor(random() * 32)::int, 1);
    end loop;
    exit when not exists (select 1 from public.member_vouchers where code = v);
  end loop;
  return v;
end $$;

-- Give a member a voucher (any source). Returns the code.
create function public.issue_voucher(p_member uuid, p_voucher uuid, p_by uuid default null) returns text
language plpgsql security definer set search_path = '' as $$
declare
  m record;
  v record;
  v_code text := public.new_voucher_code();
begin
  select * into m from public.members where id = p_member;
  select * into v from public.vouchers where id = p_voucher;
  if m.id is null or v.id is null or v.business_id <> m.business_id or not v.active then
    raise exception 'Voucher not available' using errcode = 'P0001', hint = 'voucher';
  end if;
  insert into public.member_vouchers (business_id, member_id, voucher_id, code, expires_at, issued_by)
  values (m.business_id, m.id, v.id, v_code, now() + make_interval(days => v.valid_days), p_by);
  return v_code;
end $$;

-- Discount of a voucher on a subtotal; mirrors discountFor() in money.ts.
create function public.voucher_discount(p_subtotal integer, p_kind text, p_value integer) returns integer
language sql immutable set search_path = '' as $$
  select least(p_subtotal, case when p_kind = 'percent'
    then public.div_round_half_up(p_subtotal::bigint * p_value, 10000)::integer else p_value end)
$$;

-- ---------------------------------------------------------------------------
-- Customer side (called by the server for signed-in members, service role)
-- ---------------------------------------------------------------------------
create function public.member_join(p_business uuid, p_outlet uuid, p_phone text, p_name text, p_birthday date, p_pin_hash text, p_marketing boolean)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
  w record;
begin
  if exists (select 1 from public.members where business_id = p_business and phone = p_phone) then
    raise exception 'Phone already joined' using errcode = 'P0001', hint = 'phoneTaken';
  end if;
  insert into public.members (business_id, phone, name, birthday, pin_hash, marketing_ok, joined_outlet_id)
  values (p_business, p_phone, btrim(p_name), p_birthday, p_pin_hash, coalesce(p_marketing, false), p_outlet)
  returning id into v_id;
  for w in select id from public.vouchers where business_id = p_business and source = 'welcome' and active loop
    perform public.issue_voucher(v_id, w.id);
  end loop;
  return v_id;
end $$;

-- Birthday vouchers: given once a year, during the birthday month (Malaysia time).
create function public.ensure_birthday_vouchers(p_member uuid) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  m record;
  v record;
  v_now timestamp := now() at time zone 'Asia/Kuala_Lumpur';
  n integer := 0;
begin
  select * into m from public.members where id = p_member;
  if m.id is null or m.birthday is null or extract(month from m.birthday) <> extract(month from v_now) then
    return 0;
  end if;
  for v in select * from public.vouchers where business_id = m.business_id and source = 'birthday' and active loop
    if not exists (
      select 1 from public.member_vouchers mv
      where mv.member_id = m.id and mv.voucher_id = v.id
        and extract(year from mv.issued_at at time zone 'Asia/Kuala_Lumpur') = extract(year from v_now)
    ) then
      perform public.issue_voucher(m.id, v.id);
      n := n + 1;
    end if;
  end loop;
  return n;
end $$;

-- Swap points for a voucher.
create function public.redeem_points(p_member uuid, p_voucher uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare
  m record;
  v record;
begin
  select * into m from public.members where id = p_member for update;
  select * into v from public.vouchers where id = p_voucher;
  if m.id is null or v.id is null or v.business_id <> m.business_id or v.source <> 'points' or not v.active then
    raise exception 'Voucher not available' using errcode = 'P0001', hint = 'voucher';
  end if;
  if m.points < v.points_cost then
    raise exception 'Not enough points' using errcode = 'P0001', hint = 'points';
  end if;
  update public.members set points = points - v.points_cost where id = m.id;
  insert into public.member_ledger (business_id, member_id, points, reason, note)
  values (m.business_id, m.id, -v.points_cost, 'redeem', left(v.name, 200));
  return public.issue_voucher(m.id, v.id);
end $$;

-- ---------------------------------------------------------------------------
-- Staff side
-- ---------------------------------------------------------------------------

-- Pay a table's bill with a member and/or a voucher (online only). The
-- voucher's member is used when only a voucher is given. Replays of the same
-- client_ref return the first bill unchanged.
create function public.pay_bill_member(
  p_client_ref uuid,
  p_outlet uuid,
  p_table_label text,
  p_picks jsonb,
  p_split boolean,
  p_method text,
  p_cash_received integer,
  p_member uuid,
  p_voucher_code text
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_bill uuid;
  b record;
  o record;
  ls record;
  mv record;
  vt record;
  v_mv uuid;
  v_vname text;
  v_kind text;
  v_value integer;
  v_min integer := 0;
  v_member uuid := p_member;
  v_disc integer := 0;
  v_tot public.bill_totals;
  v_points integer := 0;
  v_stamps integer := 0;
  v_reward record;
begin
  select * into o from public.outlets where id = p_outlet;
  if o.id is null then raise exception 'Unknown outlet' using errcode = 'P0001'; end if;
  perform public.require_cashier(o.business_id, p_outlet);
  -- Already paid by an earlier try: nothing more to do.
  select id into v_bill from public.bills where outlet_id = p_outlet and client_ref = p_client_ref;
  if v_bill is not null then return v_bill; end if;

  if p_voucher_code is not null and btrim(p_voucher_code) <> '' then
    select * into mv from public.member_vouchers where code = upper(btrim(p_voucher_code)) and business_id = o.business_id for update;
    if mv.id is null then raise exception 'Unknown voucher' using errcode = 'P0001', hint = 'voucherUnknown'; end if;
    if mv.used_at is not null then raise exception 'Voucher used' using errcode = 'P0001', hint = 'voucherUsed'; end if;
    if mv.expires_at < now() then raise exception 'Voucher expired' using errcode = 'P0001', hint = 'voucherExpired'; end if;
    if v_member is not null and v_member <> mv.member_id then
      raise exception 'Voucher belongs to another member' using errcode = 'P0001', hint = 'voucherOther';
    end if;
    v_member := mv.member_id;
    select * into vt from public.vouchers where id = mv.voucher_id;
    v_mv := mv.id; v_vname := vt.name; v_kind := vt.kind; v_value := vt.value; v_min := vt.min_spend;
  end if;
  if v_member is not null and not exists (select 1 from public.members where id = v_member and business_id = o.business_id) then
    raise exception 'Unknown member' using errcode = 'P0001', hint = 'memberUnknown';
  end if;

  v_bill := public.pay_bill_ref(p_client_ref, p_outlet, p_table_label, p_picks, p_split, p_method, null);
  select * into b from public.bills where id = v_bill;

  if v_mv is not null then
    if b.subtotal < v_min then
      raise exception 'Minimum spend not reached' using errcode = 'P0001', hint = 'minSpend';
    end if;
    v_disc := public.voucher_discount(b.subtotal, v_kind, v_value);
  end if;
  v_tot := public.calc_totals(b.subtotal - v_disc, b.service_bp, b.sst_bp, o.cash_rounding, o.currency, b.is_cash);
  if p_cash_received is not null and (not b.is_cash or p_cash_received < v_tot.total) then
    raise exception 'Cash received is less than the total' using errcode = 'P0001', hint = 'short';
  end if;

  select * into ls from public.loyalty_settings where business_id = o.business_id;
  if v_member is not null then
    if coalesce(ls.points_on, true) then
      v_points := floor(v_tot.total::numeric * coalesce(ls.points_per_unit, 1) / 100)::integer;
    end if;
    if coalesce(ls.stamps_on, false) then v_stamps := 1; end if;
  end if;

  update public.bills set
    discount = v_disc,
    voucher_name = v_vname,
    service_charge = v_tot.service_charge, sst = v_tot.sst, rounding = v_tot.rounding, total = v_tot.total,
    cash_received = p_cash_received,
    member_id = v_member,
    member_voucher_id = v_mv,
    points_earned = v_points,
    stamps_earned = v_stamps
  where id = v_bill;

  if v_mv is not null then
    update public.member_vouchers set used_at = now(), used_bill_id = v_bill where id = v_mv;
  end if;
  if v_member is not null then
    update public.members set points = points + v_points, stamps = stamps + v_stamps, visits = visits + 1, last_visit_at = now()
    where id = v_member;
    insert into public.member_ledger (business_id, member_id, outlet_id, bill_id, points, stamps, reason, created_by)
    values (o.business_id, v_member, p_outlet, v_bill, v_points, v_stamps, 'earn', auth.uid());
    -- Full stamp card: swap the stamps for the stamp-card voucher.
    if v_stamps > 0 and (select stamps from public.members where id = v_member) >= ls.stamps_needed then
      select * into v_reward from public.vouchers where business_id = o.business_id and source = 'stamps' and active order by created_at limit 1;
      if v_reward.id is not null then
        update public.members set stamps = stamps - ls.stamps_needed where id = v_member;
        insert into public.member_ledger (business_id, member_id, outlet_id, bill_id, stamps, reason, note, created_by)
        values (o.business_id, v_member, p_outlet, v_bill, -ls.stamps_needed, 'stamp_reward', left(v_reward.name, 200), auth.uid());
        perform public.issue_voucher(v_member, v_reward.id, auth.uid());
      end if;
    end if;
  end if;
  return v_bill;
end $$;

-- Owner/manager: add or take away points by hand (with a reason).
create function public.adjust_member_points(p_member uuid, p_points integer, p_note text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  m record;
begin
  select * into m from public.members where id = p_member for update;
  if m.id is null or not public.has_business_role(m.business_id, '{owner,manager}') then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if p_points = 0 or char_length(btrim(coalesce(p_note, ''))) = 0 then
    raise exception 'Points and a reason are needed' using errcode = 'P0001', hint = 'reason';
  end if;
  if m.points + p_points < 0 then raise exception 'Not enough points' using errcode = 'P0001', hint = 'points'; end if;
  update public.members set points = points + p_points where id = m.id;
  insert into public.member_ledger (business_id, member_id, points, reason, note, created_by)
  values (m.business_id, m.id, p_points, 'adjust', left(btrim(p_note), 200), auth.uid());
end $$;

-- Owner/manager: give a member a voucher by hand.
create function public.give_member_voucher(p_member uuid, p_voucher uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare
  m record;
begin
  select * into m from public.members where id = p_member;
  if m.id is null or not public.has_business_role(m.business_id, '{owner,manager}') then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  return public.issue_voucher(p_member, p_voucher, auth.uid());
end $$;

-- Void: points and stamps earned on the bill are taken back (never below 0)
-- and its voucher can be used again.
create or replace function public.void_bill(p_bill uuid, p_reason text, p_note text default '', p_pin text default null) returns text
language plpgsql security definer set search_path = '' as $$
declare
  b record;
  l record;
  v_twin uuid;
  v_approver uuid;
  v_ids uuid[];
  r record;
begin
  select * into b from public.bills where id = p_bill for update;
  if b.id is null then raise exception 'Unknown bill' using errcode = 'P0001'; end if;
  perform public.require_cashier(b.business_id, b.outlet_id);
  if b.voided_at is not null then raise exception 'Already voided' using errcode = 'P0001', hint = 'state'; end if;
  if char_length(btrim(coalesce(p_reason, ''))) = 0 then raise exception 'Reason required' using errcode = 'P0001', hint = 'reason'; end if;
  v_approver := public.approve_action(b.business_id, p_pin);
  if v_approver is null then return 'pinWrong'; end if;
  v_ids := case when b.share_group is null then array[p_bill]
    else (select array_agg(id) from public.bills where share_group = b.share_group and voided_at is null) end;
  update public.bills set voided_at = now(), void_reason = left(p_reason, 80), void_note = left(coalesce(p_note, ''), 200),
    voided_by = auth.uid(), void_approved_by = v_approver
  where id = any (v_ids);
  for r in select * from public.bills where id = any (v_ids) and member_id is not null loop
    update public.members set points = greatest(0, points - r.points_earned), stamps = greatest(0, stamps - r.stamps_earned),
      visits = greatest(0, visits - 1)
    where id = r.member_id;
    insert into public.member_ledger (business_id, member_id, outlet_id, bill_id, points, stamps, reason, created_by)
    values (r.business_id, r.member_id, r.outlet_id, r.id, -r.points_earned, -r.stamps_earned, 'void', auth.uid());
    if r.member_voucher_id is not null then
      update public.member_vouchers set used_at = null, used_bill_id = null where id = r.member_voucher_id;
    end if;
  end loop;
  for l in select * from public.order_lines where bill_id = any (v_ids) loop
    select id into v_twin from public.order_lines
    where order_id = l.order_id and bill_id is null and id <> l.id
      and item_id is not distinct from l.item_id and options = l.options and note = l.note and unit_price = l.unit_price
    limit 1;
    if v_twin is not null then
      update public.order_lines set qty = qty + l.qty where id = v_twin;
      delete from public.order_lines where id = l.id;
    else
      update public.order_lines set bill_id = null where id = l.id;
    end if;
  end loop;
  return null;
end $$;

do $$
declare f text;
begin
  -- server only (service role)
  foreach f in array array['member_join(uuid, uuid, text, text, date, text, boolean)', 'ensure_birthday_vouchers(uuid)', 'redeem_points(uuid, uuid)',
                           'issue_voucher(uuid, uuid, uuid)', 'new_voucher_code()'] loop
    execute format('revoke execute on function public.%s from public, anon, authenticated', f);
    execute format('grant execute on function public.%s to service_role', f);
  end loop;
  -- staff (checked inside)
  foreach f in array array['pay_bill_member(uuid, uuid, text, jsonb, boolean, text, integer, uuid, text)', 'adjust_member_points(uuid, integer, text)',
                           'give_member_voucher(uuid, uuid)'] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

-- ===== 20261206000017_demo.sql =====
-- Demo cafe: one shared business for "Try the demo", rebuilt fresh the first
-- time someone opens /demo each day (Malaysia time). Demo businesses can't
-- upload files (storage policy below); the app also blocks staff logins and
-- new businesses for the demo account.

alter table public.businesses add column is_demo boolean not null default false;

-- No uploads into a demo business's folder.
create or replace function public.can_edit_media(p_path text) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare
  parts text[] := string_to_array(p_path, '/');
  v_business uuid;
  v_outlet uuid;
  uuid_re constant text := '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
begin
  if array_length(parts, 1) <> 3 or parts[1] !~ uuid_re or parts[2] !~ uuid_re
     or parts[3] !~ '^[A-Za-z0-9_-]{1,80}\.(jpg|jpeg|png|webp)$' then
    return false;
  end if;
  v_business := parts[1]::uuid;
  v_outlet := parts[2]::uuid;
  return exists (select 1 from public.outlets o where o.id = v_outlet and o.business_id = v_business)
    and not exists (select 1 from public.businesses b where b.id = v_business and b.is_demo)
    and public.has_business_role(v_business, '{owner,manager}')
    and public.can_access_outlet(v_business, v_outlet);
end $$;

-- p_menu: {categories: [{name, name_ms, name_zh, station, sort}], items: [{category, name, name_ms, name_zh, description, price, photo, options, sort}]}
-- Returns the demo outlet. Does nothing (returns today's outlet) if already rebuilt today.
create function public.reset_demo(p_owner uuid, p_menu jsonb, p_pin_hash text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_today date := (now() at time zone 'Asia/Kuala_Lumpur')::date;
  v_business uuid;
  v_outlet uuid;
  v_cat jsonb;
  v_item jsonb;
  v_items uuid[];
  v_prices integer[];
  v_names text[];
  v_names_zh text[];
  v_simple uuid[];
  v_simple_prices integer[];
  d integer;
  n integer;
  k integer;
  v_lines jsonb;
  v_sub integer;
  v_pick integer;
  v_qty integer;
  v_method text;
  v_cash boolean;
  v_tot public.bill_totals;
  v_at timestamptz;
  v_count integer;
  v_now_local timestamp := now() at time zone 'Asia/Kuala_Lumpur';
  v_order uuid;
  v_ali uuid;
  v_points uuid;
  v_t2 uuid;
  v_t4 uuid;
  methods constant text[] := array['cash', 'cash', 'card', 'tng', 'duitnow', 'grab'];
begin
  if not exists (select 1 from auth.users where id = p_owner) then
    raise exception 'Unknown demo owner' using errcode = 'P0001';
  end if;
  perform pg_advisory_xact_lock(hashtext('aomi-demo-reset'));
  select o.id into v_outlet from public.businesses b join public.outlets o on o.business_id = b.id
  where b.is_demo and (b.created_at at time zone 'Asia/Kuala_Lumpur')::date = v_today
  order by o.created_at limit 1;
  if v_outlet is not null then return v_outlet; end if;

  delete from public.businesses where is_demo;

  insert into public.businesses (name, created_by, is_demo) values ('AOMI Demo Cafe', p_owner, true) returning id into v_business;
  insert into public.business_members (business_id, user_id, role) values (v_business, p_owner, 'owner');
  insert into public.outlets (business_id, name, currency, sst_bp, service_charge_bp, cash_rounding, company_reg_no, sst_reg_no, address, phone,
    receipt_footer, brand_color, logo_path, cover_path)
  values (v_business, 'Bangsar', 'MYR', 600, 1000, true, '202601012345 (1234567-A)', 'W10-2601-32000001',
    E'12 Jalan Telawi 3\nBangsar Baru, 59100 Kuala Lumpur', '03-2201 2345', 'Thank you! Follow us @aomidemocafe',
    '#c2410c', '/demo/logo.png', '/demo/cover.jpg')
  returning id into v_outlet;
  -- Everything unlocked in the demo.
  insert into public.outlet_addons (outlet_id, business_id, addon, status) values (v_outlet, v_business, 'all_in_pro', 'active');
  insert into public.dining_tables (business_id, outlet_id, label, sort)
  select v_business, v_outlet, g::text, g from generate_series(1, 8) as g;

  -- Menu
  for v_cat in select * from jsonb_array_elements(p_menu -> 'categories') loop
    insert into public.menu_categories (business_id, outlet_id, name, name_ms, name_zh, sort)
    values (v_business, v_outlet, v_cat ->> 'name', coalesce(v_cat ->> 'name_ms', ''), coalesce(v_cat ->> 'name_zh', ''), (v_cat ->> 'sort')::int);
  end loop;
  for v_item in select * from jsonb_array_elements(p_menu -> 'items') loop
    insert into public.menu_items (business_id, outlet_id, category_id, name, name_ms, name_zh, description, price, option_groups, photo_path, sort)
    values (v_business, v_outlet,
      (select id from public.menu_categories where outlet_id = v_outlet and name = v_item ->> 'category'),
      v_item ->> 'name', coalesce(v_item ->> 'name_ms', ''), coalesce(v_item ->> 'name_zh', ''), coalesce(v_item ->> 'description', ''),
      (v_item ->> 'price')::int, coalesce(v_item -> 'options', '[]'), v_item ->> 'photo', (v_item ->> 'sort')::int);
  end loop;
  select array_agg(id order by sort, name), array_agg(price order by sort, name), array_agg(name order by sort, name), array_agg(name_zh order by sort, name)
    into v_items, v_prices, v_names, v_names_zh from public.menu_items where outlet_id = v_outlet;
  select array_agg(id order by name), array_agg(price order by name) into v_simple, v_simple_prices
    from public.menu_items where outlet_id = v_outlet and option_groups = '[]'::jsonb;

  -- Kitchen and bar screens (drinks and cakes to the bar, food to the kitchen)
  insert into public.kitchen_screens (business_id, outlet_id, name, sound, category_ids)
  values
    (v_business, v_outlet, 'Kitchen', 'bell', (select array_agg(c.id) from public.menu_categories c
       where c.outlet_id = v_outlet and c.name in (select x ->> 'name' from jsonb_array_elements(p_menu -> 'categories') x where x ->> 'station' = 'kitchen'))),
    (v_business, v_outlet, 'Bar', 'chime', (select array_agg(c.id) from public.menu_categories c
       where c.outlet_id = v_outlet and c.name in (select x ->> 'name' from jsonb_array_elements(p_menu -> 'categories') x where x ->> 'station' = 'bar')));

  -- Loyalty: points, an 8-stamp card, vouchers and three members
  insert into public.loyalty_settings (business_id, points_on, points_per_unit, stamps_on, stamps_needed) values (v_business, true, 1, true, 8);
  insert into public.vouchers (business_id, name, kind, value, min_spend, source, points_cost, valid_days) values
    (v_business, 'Welcome RM3 off', 'amount', 300, 0, 'welcome', null, 30),
    (v_business, 'Birthday free drink', 'amount', 990, 0, 'birthday', null, 31),
    (v_business, 'RM5 off', 'amount', 500, 0, 'points', 100, 30),
    (v_business, 'Free coffee', 'amount', 990, 0, 'stamps', null, 30),
    (v_business, '10% off', 'percent', 1000, 3000, 'manual', null, 14);
  insert into public.members (business_id, phone, name, birthday, pin_hash, marketing_ok, points, stamps, visits, last_visit_at, joined_outlet_id, created_at) values
    (v_business, '+60123456701', 'Ali Hassan', (v_today - interval '30 years')::date, p_pin_hash, true, 128, 5, 9, now() - interval '2 days', v_outlet, now() - interval '40 days'),
    (v_business, '+60123456702', 'Mei Ling Tan', '1995-03-14', p_pin_hash, true, 64, 2, 4, now() - interval '5 days', v_outlet, now() - interval '20 days'),
    (v_business, '+60123456703', 'Siva Kumar', null, p_pin_hash, false, 230, 7, 15, now() - interval '1 day', v_outlet, now() - interval '60 days');
  select id into v_ali from public.members where business_id = v_business and phone = '+60123456701';
  select id into v_points from public.vouchers where business_id = v_business and source = 'points';
  perform public.issue_voucher(v_ali, v_points);

  -- Sales for the past week and earlier today, so Reports has something to show.
  -- Today's receipts take their numbers from the normal counter, so visitors' payments follow on.
  for d in 0..7 loop
    v_count := case when d = 0 then greatest(0, least(10, extract(hour from v_now_local)::int - 8)) else 8 + floor(random() * 9)::int end;
    for n in 1..v_count loop
      v_lines := '[]'; v_sub := 0;
      for k in 1..(1 + floor(random() * 3)::int) loop
        v_pick := 1 + floor(random() * array_length(v_items, 1))::int;
        v_qty := 1 + floor(random() * 2)::int;
        v_lines := v_lines || jsonb_build_object('name', v_names[v_pick], 'name_zh', v_names_zh[v_pick], 'options', '[]'::jsonb, 'unitPrice', v_prices[v_pick], 'qty', v_qty);
        v_sub := v_sub + v_prices[v_pick] * v_qty;
      end loop;
      v_method := methods[1 + floor(random() * array_length(methods, 1))::int];
      v_cash := v_method = 'cash';
      v_tot := public.calc_totals(v_sub, 1000, 600, true, 'MYR', v_cash);
      v_at := case when d = 0
        then (v_today::timestamp + interval '8 hours' + random() * (v_now_local - v_today::timestamp - interval '8 hours 20 minutes')) at time zone 'Asia/Kuala_Lumpur'
        else ((v_today - d)::timestamp + make_interval(hours => 8 + floor(random() * 13)::int, mins => floor(random() * 60)::int)) at time zone 'Asia/Kuala_Lumpur' end;
      insert into public.bills (business_id, outlet_id, receipt_no, table_label, method_id, method_name, is_cash, currency, service_bp, sst_bp,
        subtotal, service_charge, sst, rounding, total, order_nos, items, paid_at, paid_by)
      values (v_business, v_outlet,
        to_char(v_today - d, 'YYMMDD') || '-' || lpad((case when d = 0 then public.next_daily_number(v_outlet, 'receipt') else n end)::text, 3, '0'),
        (1 + floor(random() * 8)::int)::text,
        v_method, '', v_cash, 'MYR', 1000, 600, v_tot.subtotal, v_tot.service_charge, v_tot.sst, v_tot.rounding, v_tot.total,
        array['Q' || lpad(n::text, 3, '0')], v_lines, v_at, p_owner);
    end loop;
  end loop;

  -- Open tables right now: table 2 just ordered, table 4 is being prepared, a takeaway for Ali
  select id into v_t2 from public.dining_tables where outlet_id = v_outlet and label = '2';
  select id into v_t4 from public.dining_tables where outlet_id = v_outlet and label = '4';
  perform public.create_order(v_outlet, v_t2, null, 'qr', null, null, null, jsonb_build_array(
    jsonb_build_object('itemId', v_simple[1 + 0 % array_length(v_simple, 1)], 'qty', 2, 'unitPrice', v_simple_prices[1 + 0 % array_length(v_simple, 1)]),
    jsonb_build_object('itemId', v_simple[1 + 1 % array_length(v_simple, 1)], 'qty', 1, 'unitPrice', v_simple_prices[1 + 1 % array_length(v_simple, 1)])));
  select order_id into v_order from public.create_order(v_outlet, v_t4, null, 'qr', null, null, null, jsonb_build_array(
    jsonb_build_object('itemId', v_simple[1 + 2 % array_length(v_simple, 1)], 'qty', 1, 'unitPrice', v_simple_prices[1 + 2 % array_length(v_simple, 1)]),
    jsonb_build_object('itemId', v_simple[1 + 3 % array_length(v_simple, 1)], 'qty', 2, 'unitPrice', v_simple_prices[1 + 3 % array_length(v_simple, 1)])));
  update public.orders set status = 'preparing', created_at = now() - interval '12 minutes' where id = v_order;
  perform public.create_order(v_outlet, null, 'Ali', 'pos', 'Ali', null, p_owner, jsonb_build_array(
    jsonb_build_object('itemId', v_simple[1 + 4 % array_length(v_simple, 1)], 'qty', 1, 'unitPrice', v_simple_prices[1 + 4 % array_length(v_simple, 1)])));
  return v_outlet;
end $$;

revoke execute on function public.reset_demo(uuid, jsonb, text) from public, anon, authenticated;
grant execute on function public.reset_demo(uuid, jsonb, text) to service_role;

-- ===== 20261207000018_pickup.sql =====
-- Self pickup for members.
-- A member orders from the pickup link, pays the cafe's own e-wallet QR (e.g.
-- Touch 'n Go) and uploads the payment screenshot. The request waits in
-- pickup_orders (the kitchen and the table grid never see it) until the
-- cashier checks the screenshot: Accept turns it into a real order (to the
-- kitchen) and a paid bill (points for the member); Reject gives a reason.

create table public.pickup_settings (
  outlet_id uuid primary key references public.outlets (id) on delete cascade,
  business_id uuid not null references public.businesses (id) on delete cascade,
  enabled boolean not null default false,
  -- Picture of the cafe's payment QR (public media bucket).
  pay_qr_path text,
  -- e.g. "Touch 'n Go · Leafy Lane Sdn Bhd"
  pay_note text not null default '' check (char_length(pay_note) <= 120),
  updated_at timestamptz not null default now()
);

create table public.pickup_orders (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  outlet_id uuid not null references public.outlets (id) on delete cascade,
  member_id uuid not null references public.members (id) on delete cascade,
  pickup_no text not null,
  customer_name text not null,
  customer_phone text not null,
  -- [{itemId, qty, unitPrice, options, note, name, name_ms, name_zh}] priced by the server
  lines jsonb not null check (jsonb_typeof(lines) = 'array'),
  subtotal integer not null check (subtotal >= 0),
  total integer not null check (total >= 0),
  currency text not null,
  pickup_at text not null default 'asap' check (pickup_at in ('asap', '15', '30', '45', '60')),
  note text not null default '' check (char_length(note) <= 120),
  receipt_path text,
  status text not null default 'waiting' check (status in ('waiting', 'checking', 'accepted', 'rejected', 'cancelled')),
  reject_reason text check (char_length(reject_reason) <= 120),
  order_id uuid references public.orders (id) on delete set null,
  bill_id uuid references public.bills (id) on delete set null,
  created_at timestamptz not null default now(),
  receipt_at timestamptz,
  decided_at timestamptz,
  decided_by uuid references auth.users (id)
);
create index pickup_orders_outlet_idx on public.pickup_orders (outlet_id, created_at desc);
create index pickup_orders_member_idx on public.pickup_orders (member_id, created_at desc);

alter table public.pickup_settings enable row level security;
alter table public.pickup_orders enable row level security;
create policy pickup_settings_select on public.pickup_settings for select to authenticated
  using (public.can_access_outlet(business_id, outlet_id));
create policy pickup_settings_insert on public.pickup_settings for insert to authenticated
  with check (public.has_business_role(business_id, '{owner,manager}') and public.can_access_outlet(business_id, outlet_id)
    and exists (select 1 from public.outlets o where o.id = outlet_id and o.business_id = pickup_settings.business_id));
create policy pickup_settings_update on public.pickup_settings for update to authenticated
  using (public.has_business_role(business_id, '{owner,manager}') and public.can_access_outlet(business_id, outlet_id))
  with check (public.has_business_role(business_id, '{owner,manager}') and public.can_access_outlet(business_id, outlet_id));
create policy pickup_orders_select on public.pickup_orders for select to authenticated
  using (public.can_access_outlet(business_id, outlet_id));
revoke all on public.pickup_settings, public.pickup_orders from anon;
grant select, insert, update on public.pickup_settings to authenticated;
grant select on public.pickup_orders to authenticated;

-- Payment screenshots: private. Paths <business_id>/<outlet_id>/<file>; the
-- server uploads them for the customer, outlet staff may view them.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('pickup-receipts', 'pickup-receipts', false, 3145728, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

create function public.can_view_outlet_file(p_path text) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare
  parts text[] := string_to_array(p_path, '/');
  uuid_re constant text := '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
begin
  if array_length(parts, 1) <> 3 or parts[1] !~ uuid_re or parts[2] !~ uuid_re then return false; end if;
  return public.can_access_outlet(parts[1]::uuid, parts[2]::uuid);
end $$;
create policy pickup_receipts_select on storage.objects for select to authenticated
  using (bucket_id = 'pickup-receipts' and public.can_view_outlet_file(name));

-- ---------------------------------------------------------------------------
-- Customer side (server only, service role). The server has checked the
-- member's signed session and priced the lines from the menu.
-- p_lines: [{itemId, qty, unitPrice, options, note}]
-- ---------------------------------------------------------------------------
create function public.place_pickup(p_outlet uuid, p_member uuid, p_lines jsonb, p_pickup_at text, p_note text)
returns table (pickup_id uuid, pickup_no text, total integer)
language plpgsql security definer set search_path = '' as $$
declare
  o record;
  m record;
  v_line jsonb;
  v_item record;
  v_lines jsonb := '[]';
  v_sub integer := 0;
  v_tot public.bill_totals;
  v_id uuid;
  v_no text;
begin
  select * into o from public.outlets where id = p_outlet;
  if o.id is null then raise exception 'Unknown outlet' using errcode = 'P0001'; end if;
  if not exists (select 1 from public.pickup_settings s where s.outlet_id = p_outlet and s.enabled and s.pay_qr_path is not null) then
    raise exception 'Pickup is off' using errcode = 'P0001', hint = 'off';
  end if;
  select * into m from public.members where id = p_member and business_id = o.business_id;
  if m.id is null then raise exception 'Unknown member' using errcode = 'P0001', hint = 'member'; end if;
  if (select count(*) from public.pickup_orders p where p.member_id = p_member and p.status in ('waiting', 'checking')) >= 3 then
    raise exception 'Too many open pickups' using errcode = 'P0001', hint = 'tooMany';
  end if;
  if jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) not between 1 and 30 then
    raise exception 'Order must have 1 to 30 lines' using errcode = 'P0001', hint = 'lines';
  end if;
  for v_line in select * from jsonb_array_elements(p_lines) loop
    select id, name, name_ms, name_zh, sold_out into v_item
      from public.menu_items where id = (v_line ->> 'itemId')::uuid and outlet_id = p_outlet;
    if v_item.id is null then raise exception 'Item not on this menu' using errcode = 'P0001', hint = 'item'; end if;
    if v_item.sold_out then raise exception 'Item sold out' using errcode = 'P0001', hint = 'soldout:' || v_item.id; end if;
    if (v_line ->> 'qty')::integer not between 1 and 50 or (v_line ->> 'unitPrice')::integer < 0 then
      raise exception 'Bad line' using errcode = 'P0001', hint = 'lines';
    end if;
    v_lines := v_lines || jsonb_build_array(jsonb_build_object(
      'itemId', v_item.id, 'qty', (v_line ->> 'qty')::integer, 'unitPrice', (v_line ->> 'unitPrice')::integer,
      'options', coalesce(v_line -> 'options', '[]'), 'note', left(coalesce(v_line ->> 'note', ''), 120),
      'name', v_item.name, 'name_ms', v_item.name_ms, 'name_zh', v_item.name_zh));
    v_sub := v_sub + (v_line ->> 'unitPrice')::integer * (v_line ->> 'qty')::integer;
  end loop;
  -- Paid by e-wallet: no cash rounding. Same sums as the bill made on accept.
  v_tot := public.calc_totals(v_sub, o.service_charge_bp, o.sst_bp, o.cash_rounding, o.currency, false);
  v_no := 'P' || lpad(public.next_daily_number(p_outlet, 'pickup')::text, 3, '0');
  insert into public.pickup_orders (business_id, outlet_id, member_id, pickup_no, customer_name, customer_phone, lines, subtotal, total, currency, pickup_at, note)
  values (o.business_id, p_outlet, p_member, v_no, m.name, m.phone, v_lines, v_sub, v_tot.total, o.currency,
    case when p_pickup_at in ('asap', '15', '30', '45', '60') then p_pickup_at else 'asap' end, left(coalesce(btrim(p_note), ''), 120))
  returning id into v_id;
  return query select v_id, v_no, v_tot.total;
end $$;

-- Attach (or replace) the payment screenshot. Returns the replaced file's path, if any.
create function public.attach_pickup_receipt(p_pickup uuid, p_member uuid, p_path text) returns text
language plpgsql security definer set search_path = '' as $$
declare
  p record;
begin
  select * into p from public.pickup_orders where id = p_pickup and member_id = p_member for update;
  if p.id is null then raise exception 'Unknown pickup' using errcode = 'P0001', hint = 'notFound'; end if;
  if p.status not in ('waiting', 'checking') then raise exception 'Already decided' using errcode = 'P0001', hint = 'decided'; end if;
  if p_path is null or p_path not like p.business_id || '/' || p.outlet_id || '/%' then
    raise exception 'Bad path' using errcode = 'P0001', hint = 'invalid';
  end if;
  update public.pickup_orders set receipt_path = p_path, receipt_at = now(), status = 'checking' where id = p_pickup;
  return p.receipt_path;
end $$;

create function public.cancel_pickup(p_pickup uuid, p_member uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.pickup_orders set status = 'cancelled', decided_at = now()
  where id = p_pickup and member_id = p_member and status in ('waiting', 'checking');
  if not found then raise exception 'Cannot cancel' using errcode = 'P0001', hint = 'decided'; end if;
end $$;

-- ---------------------------------------------------------------------------
-- Cashier side (staff who take payments).
-- ---------------------------------------------------------------------------

-- Payment checked: send to the kitchen and record the paid bill. Returns the bill id.
create function public.accept_pickup(p_pickup uuid, p_method text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  p record;
  v_label text;
  v_order uuid;
  v_bill uuid;
begin
  select * into p from public.pickup_orders where id = p_pickup for update;
  if p.id is null then raise exception 'Unknown pickup' using errcode = 'P0001', hint = 'notFound'; end if;
  perform public.require_cashier(p.business_id, p.outlet_id);
  if p.status = 'accepted' then return p.bill_id; end if;
  if p.status not in ('waiting', 'checking') then raise exception 'Already decided' using errcode = 'P0001', hint = 'decided'; end if;
  if exists (select 1 from jsonb_array_elements(coalesce((select payment_methods from public.outlets where id = p.outlet_id), '[]')) m
             where m ->> 'id' = p_method and coalesce((m ->> 'cash')::boolean, false)) then
    raise exception 'Use an e-wallet or card method' using errcode = 'P0001', hint = 'method';
  end if;
  v_label := 'Pickup ' || p.pickup_no;
  select c.order_id into v_order
  from public.create_order(p.outlet_id, null, v_label, 'pos', p.customer_name, null, auth.uid(), p.lines) c;
  v_bill := public.pay_bill_member(gen_random_uuid(), p.outlet_id, v_label, null, false, p_method, null, p.member_id, null);
  update public.pickup_orders set status = 'accepted', order_id = v_order, bill_id = v_bill, decided_at = now(), decided_by = auth.uid()
  where id = p_pickup;
  return v_bill;
end $$;

create function public.reject_pickup(p_pickup uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  p record;
begin
  select * into p from public.pickup_orders where id = p_pickup for update;
  if p.id is null then raise exception 'Unknown pickup' using errcode = 'P0001', hint = 'notFound'; end if;
  perform public.require_cashier(p.business_id, p.outlet_id);
  if p.status not in ('waiting', 'checking') then raise exception 'Already decided' using errcode = 'P0001', hint = 'decided'; end if;
  if char_length(btrim(coalesce(p_reason, ''))) = 0 then raise exception 'Reason needed' using errcode = 'P0001', hint = 'reason'; end if;
  update public.pickup_orders set status = 'rejected', reject_reason = left(btrim(p_reason), 120), decided_at = now(), decided_by = auth.uid()
  where id = p_pickup;
end $$;

do $$
declare f text;
begin
  foreach f in array array['place_pickup(uuid, uuid, jsonb, text, text)', 'attach_pickup_receipt(uuid, uuid, text)', 'cancel_pickup(uuid, uuid)'] loop
    execute format('revoke execute on function public.%s from public, anon, authenticated', f);
    execute format('grant execute on function public.%s to service_role', f);
  end loop;
  foreach f in array array['accept_pickup(uuid, text)', 'reject_pickup(uuid, text)'] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

-- ===== 20261208000019_scanner_phones.sql =====
-- Scanner phones: the cafe's own phone, paired by a secret link (no staff
-- login on the phone, like kitchen screens). Staff scan a customer's member
-- card or voucher QR with it; the open payment screen on the cashier tablet
-- picks the scan up within a couple of seconds. Owners can switch the
-- feature off (outlets.features.phoneScanner = false).

create table public.scanner_devices (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  outlet_id uuid not null references public.outlets (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 40),
  token text not null unique default public.new_qr_token(),
  created_at timestamptz not null default now(),
  last_seen_at timestamptz
);
create index scanner_devices_outlet_idx on public.scanner_devices (outlet_id);

create trigger scanner_devices_tenant before insert or update on public.scanner_devices
  for each row execute function public.check_menu_tenant();

alter table public.scanner_devices enable row level security;
create policy scanner_devices_select on public.scanner_devices for select to authenticated
  using (public.can_access_outlet(business_id, outlet_id));
create policy scanner_devices_write on public.scanner_devices for all to authenticated
  using (public.has_business_role(business_id, '{owner,manager}') and public.can_access_outlet(business_id, outlet_id))
  with check (public.has_business_role(business_id, '{owner,manager}') and public.can_access_outlet(business_id, outlet_id));
revoke all on public.scanner_devices from anon;
grant select, delete on public.scanner_devices to authenticated;
grant insert (business_id, outlet_id, name) on public.scanner_devices to authenticated;
grant update (name) on public.scanner_devices to authenticated;

create table public.scanner_scans (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  outlet_id uuid not null references public.outlets (id) on delete cascade,
  device_id uuid not null references public.scanner_devices (id) on delete cascade,
  -- "AOMI-M:+60123456789" (member card) or "AOMI-V:ABCD2345" (voucher)
  code text not null check (code ~ '^AOMI-[MV]:[A-Za-z0-9+]{4,20}$'),
  created_at timestamptz not null default now(),
  taken_at timestamptz,
  taken_by uuid references auth.users (id)
);
create index scanner_scans_outlet_idx on public.scanner_scans (outlet_id, created_at desc);
alter table public.scanner_scans enable row level security;
revoke all on public.scanner_scans from anon, authenticated;

-- How long a scan waits for a payment screen to pick it up.
create function public.scan_wait() returns interval language sql immutable as $$ select interval '2 minutes' $$;

-- Phone (server, service role): send a scanned code. Returns the scan id.
create function public.submit_scan(p_token text, p_code text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  d record;
  v_id uuid;
begin
  select s.*, o.features into d from public.scanner_devices s join public.outlets o on o.id = s.outlet_id where s.token = p_token;
  if d.id is null then raise exception 'Unknown phone' using errcode = 'P0001', hint = 'unpaired'; end if;
  if coalesce(d.features ->> 'phoneScanner', 'true') = 'false' then raise exception 'Scanner is off' using errcode = 'P0001', hint = 'off'; end if;
  if p_code !~ '^AOMI-[MV]:[A-Za-z0-9+]{4,20}$' then raise exception 'Not a member or voucher QR' using errcode = 'P0001', hint = 'notMember'; end if;
  if (select count(*) from public.scanner_scans where device_id = d.id and created_at > now() - interval '1 minute') >= 30 then
    raise exception 'Too many scans' using errcode = 'P0001', hint = 'rate';
  end if;
  update public.scanner_devices set last_seen_at = now() where id = d.id;
  -- A new scan replaces this phone's earlier scan that nobody picked up.
  update public.scanner_scans set taken_at = now() where device_id = d.id and taken_at is null;
  insert into public.scanner_scans (business_id, outlet_id, device_id, code) values (d.business_id, d.outlet_id, d.id, p_code)
  returning id into v_id;
  return v_id;
end $$;

-- Phone (server): has the cashier picked this scan up? 'taken', 'waiting' or 'expired'.
create function public.scan_state(p_token text, p_scan uuid) returns text
language sql stable security definer set search_path = '' as $$
  select case when sc.taken_at is not null and sc.taken_by is not null then 'taken'
              when sc.taken_at is null and sc.created_at > now() - public.scan_wait() then 'waiting'
              else 'expired' end
  from public.scanner_scans sc join public.scanner_devices d on d.id = sc.device_id
  where sc.id = p_scan and d.token = p_token;
$$;

-- Cashier (payment screen open): take the newest waiting scan at this outlet, if any.
create function public.take_scan(p_outlet uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_business uuid;
  v_code text;
begin
  select business_id into v_business from public.outlets where id = p_outlet;
  if v_business is null then raise exception 'Unknown outlet' using errcode = 'P0001'; end if;
  perform public.require_cashier(v_business, p_outlet);
  update public.scanner_scans set taken_at = now(), taken_by = auth.uid()
  where id = (
    select id from public.scanner_scans
    where outlet_id = p_outlet and taken_at is null and created_at > now() - public.scan_wait()
    order by created_at desc limit 1
    for update skip locked
  )
  returning code into v_code;
  return v_code;
end $$;

do $$
declare f text;
begin
  foreach f in array array['submit_scan(text, text)', 'scan_state(text, uuid)'] loop
    execute format('revoke execute on function public.%s from public, anon, authenticated', f);
    execute format('grant execute on function public.%s to service_role', f);
  end loop;
  execute 'revoke execute on function public.take_scan(uuid) from public, anon';
  execute 'grant execute on function public.take_scan(uuid) to authenticated';
end $$;

-- ===== 20261209000020_birthdays.sql =====
-- Birthday list with one-tap WhatsApp (Members tab → Birthdays).
-- The owner sees members with a birthday this month or next, and sends a
-- greeting by WhatsApp to those who agreed to receive messages. Tapping it
-- issues the birthday voucher (if any) and marks the member as greeted.

alter table public.members add column birthday_sent_year smallint;
alter table public.loyalty_settings add column birthday_message text not null default '' check (char_length(birthday_message) <= 500);

-- Members with a birthday in this month (1–12), in day order. Owners and managers only.
create function public.birthday_members(p_business uuid, p_month integer)
returns table (id uuid, name text, phone text, birthday date, marketing_ok boolean, sent_this_year boolean, voucher_this_year boolean, points integer)
language plpgsql stable security definer set search_path = '' as $$
declare
  v_year integer := extract(year from now() at time zone 'Asia/Kuala_Lumpur');
begin
  if not public.has_business_role(p_business, '{owner,manager}') then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if p_month not between 1 and 12 then raise exception 'Bad month' using errcode = 'P0001'; end if;
  return query
    select m.id, m.name, m.phone, m.birthday, m.marketing_ok,
      coalesce(m.birthday_sent_year = v_year, false),
      exists (
        select 1 from public.member_vouchers mv join public.vouchers v on v.id = mv.voucher_id
        where mv.member_id = m.id and v.source = 'birthday'
          and extract(year from mv.issued_at at time zone 'Asia/Kuala_Lumpur') = v_year
      ),
      m.points
    from public.members m
    where m.business_id = p_business and m.birthday is not null and extract(month from m.birthday) = p_month
    order by extract(day from m.birthday), m.name;
end $$;

-- WhatsApp tapped: mark greeted this year and give the birthday voucher (in the birthday month).
-- Returns how many vouchers were issued now.
create function public.mark_birthday_sent(p_member uuid) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  m record;
begin
  select * into m from public.members where id = p_member;
  if m.id is null or not public.has_business_role(m.business_id, '{owner,manager}') then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if not m.marketing_ok then raise exception 'No consent' using errcode = 'P0001', hint = 'noConsent'; end if;
  update public.members set birthday_sent_year = extract(year from now() at time zone 'Asia/Kuala_Lumpur') where id = p_member;
  return public.ensure_birthday_vouchers(p_member);
end $$;

revoke execute on function public.birthday_members(uuid, integer) from public, anon;
grant execute on function public.birthday_members(uuid, integer) to authenticated;
revoke execute on function public.mark_birthday_sent(uuid) from public, anon;
grant execute on function public.mark_birthday_sent(uuid) to authenticated;

-- ===== 20261210000021_admin.sql =====
-- AOMI Admin: the AOMI team's own console (/admin) to look after customer
-- businesses: plans and add-ons, feature switches, suspend/reactivate,
-- internal notes, with every action written to an audit log.
--
-- Only the server (service role) reads or writes these tables, after it has
-- checked that the signed-in person is in platform_admins. Customer staff
-- (authenticated) can never see them.

create table public.platform_admins (
  user_id uuid primary key references auth.users (id) on delete cascade,
  -- super: everything incl. the AOMI team; support: manage businesses; viewer: read only.
  role text not null check (role in ('super', 'support', 'viewer')),
  created_at timestamptz not null default now(),
  created_by uuid references auth.users (id) on delete set null
);
alter table public.platform_admins enable row level security;
revoke all on public.platform_admins from anon, authenticated;

create table public.admin_audit (
  id bigint generated always as identity primary key,
  admin_id uuid references auth.users (id) on delete set null,
  admin_email text not null,
  action text not null check (char_length(action) <= 60),
  business_id uuid references public.businesses (id) on delete set null,
  outlet_id uuid references public.outlets (id) on delete set null,
  detail jsonb not null default '{}',
  created_at timestamptz not null default now()
);
create index admin_audit_created_idx on public.admin_audit (created_at desc);
create index admin_audit_business_idx on public.admin_audit (business_id, created_at desc);
alter table public.admin_audit enable row level security;
revoke all on public.admin_audit from anon, authenticated;

create table public.admin_notes (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  admin_id uuid references auth.users (id) on delete set null,
  admin_email text not null,
  body text not null check (char_length(btrim(body)) between 1 and 2000),
  created_at timestamptz not null default now()
);
create index admin_notes_business_idx on public.admin_notes (business_id, created_at desc);
alter table public.admin_notes enable row level security;
revoke all on public.admin_notes from anon, authenticated;

-- Suspended businesses can't use the owner app or take customer orders.
alter table public.businesses add column suspended_at timestamptz;
alter table public.businesses add column suspended_reason text check (char_length(suspended_reason) <= 200);

-- Where an add-on came from: billing (the payment gateway, later) or AOMI admin (comp, trial, pilot).
alter table public.outlet_addons add column source text not null default 'billing' check (source in ('billing', 'admin'));
alter table public.outlet_addons add column note text check (char_length(note) <= 200);
alter table public.outlet_addons add column updated_at timestamptz not null default now();

-- Platform numbers for the admin overview (demo cafe left out). Server only.
create function public.admin_overview(p_tz text default 'Asia/Kuala_Lumpur') returns jsonb
language sql stable security definer set search_path = '' as $$
  with real_biz as (select id, created_at, suspended_at from public.businesses where not is_demo),
  today as (select (now() at time zone p_tz)::date as d)
  select jsonb_build_object(
    'businesses', (select count(*) from real_biz),
    'suspended', (select count(*) from real_biz where suspended_at is not null),
    'newThisWeek', (select count(*) from real_biz where created_at > now() - interval '7 days'),
    'outlets', (select count(*) from public.outlets o join real_biz b on b.id = o.business_id),
    'activeOutlets7d', (select count(distinct o.outlet_id) from public.orders o join real_biz b on b.id = o.business_id where o.created_at > now() - interval '7 days'),
    'ordersToday', (select count(*) from public.orders o join real_biz b on b.id = o.business_id, today where (o.created_at at time zone p_tz)::date = today.d and o.cancelled_at is null),
    'salesToday', (select coalesce(sum(bl.total), 0) from public.bills bl join real_biz b on b.id = bl.business_id, today where (bl.paid_at at time zone p_tz)::date = today.d and bl.voided_at is null and bl.currency = 'MYR'),
    'sales30d', (select coalesce(sum(bl.total), 0) from public.bills bl join real_biz b on b.id = bl.business_id where bl.paid_at > now() - interval '30 days' and bl.voided_at is null and bl.currency = 'MYR'),
    'members', (select count(*) from public.members m join real_biz b on b.id = m.business_id),
    'paidAddons', (select count(*) from public.outlet_addons a join real_biz b on b.id = a.business_id where a.status = 'active' and a.source = 'billing'),
    'adminAddons', (select count(*) from public.outlet_addons a join real_biz b on b.id = a.business_id where a.status in ('active', 'trialing') and a.source = 'admin'
                      and (a.current_period_end is null or a.current_period_end > now())),
    'proOutlets', (select count(*) from public.outlet_addons a join real_biz b on b.id = a.business_id where a.addon = 'all_in_pro' and a.status in ('active', 'trialing')
                      and (a.current_period_end is null or a.current_period_end > now())),
    'trialsEnding7d', (select count(*) from public.outlet_addons a join real_biz b on b.id = a.business_id where a.status = 'trialing'
                      and a.current_period_end between now() and now() + interval '7 days')
  );
$$;

-- Usage per business for the list and detail pages. Server only.
create function public.admin_business_stats(p_businesses uuid[]) returns table (
  business_id uuid, outlets integer, orders30d integer, sales30d bigint, last_order_at timestamptz, members integer, tables integer, menu_items integer
)
language sql stable security definer set search_path = '' as $$
  select b.id,
    (select count(*)::int from public.outlets o where o.business_id = b.id),
    (select count(*)::int from public.orders o where o.business_id = b.id and o.created_at > now() - interval '30 days' and o.cancelled_at is null),
    (select coalesce(sum(bl.total), 0)::bigint from public.bills bl where bl.business_id = b.id and bl.paid_at > now() - interval '30 days' and bl.voided_at is null),
    (select max(o.created_at) from public.orders o where o.business_id = b.id),
    (select count(*)::int from public.members m where m.business_id = b.id),
    (select count(*)::int from public.dining_tables t where t.business_id = b.id),
    (select count(*)::int from public.menu_items i where i.business_id = b.id)
  from public.businesses b where b.id = any(p_businesses);
$$;

do $$
declare f text;
begin
  foreach f in array array['admin_overview(text)', 'admin_business_stats(uuid[])'] loop
    execute format('revoke execute on function public.%s from public, anon, authenticated', f);
    execute format('grant execute on function public.%s to service_role', f);
  end loop;
end $$;

-- ===== 20261211000022_plans.sql =====
-- Plans: AOMI Admin decides whether plans are enforced, and edits prices and
-- free-plan limits without a code change.
--
-- enforce_plans = false (pilot mode, the default): every cafe gets every
-- feature, except "Remove Powered by AOMI" and the custom domain, which stay
-- paid. enforce_plans = true: features need their add-on (or All-in Pro).

create table public.platform_settings (
  key text primary key check (key ~ '^[a-z_]{1,40}$'),
  value jsonb not null,
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users (id) on delete set null
);
alter table public.platform_settings enable row level security;
revoke all on public.platform_settings from anon, authenticated;
insert into public.platform_settings (key, value) values ('enforce_plans', 'false') on conflict (key) do nothing;

create function public.plans_enforced() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select value = 'true'::jsonb from public.platform_settings where key = 'enforce_plans'), false);
$$;
grant execute on function public.plans_enforced() to anon, authenticated, service_role;

-- Free plan table count (AOMI Admin → Plans & prices; 5 if not set).
create function public.free_table_limit() returns integer
language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select least(greatest((value -> 'limits' ->> 'freeTables')::integer, 1), 500) from public.platform_settings
     where key = 'plans' and (value -> 'limits' ->> 'freeTables') ~ '^[0-9]{1,3}$'),
    5);
$$;

-- Add-ons that are always paid, even in pilot mode.
create function public.always_paid_addon(p_addon text) returns boolean
language sql immutable set search_path = '' as $$ select p_addon in ('remove_branding', 'custom_domain') $$;

create or replace function public.has_addon(p_outlet uuid, p_addon text) returns boolean
language sql stable security definer set search_path = '' as $$
  select (not public.plans_enforced() and not public.always_paid_addon(p_addon))
    or exists (
      select 1 from public.outlet_addons a
      where a.outlet_id = p_outlet
        and a.addon in (p_addon, 'all_in_pro')
        and a.status in ('trialing', 'active')
        and (a.current_period_end is null or a.current_period_end > now())
    );
$$;

-- Members and vouchers belong to the whole business: any outlet with the add-on counts.
create function public.business_has_addon(p_business uuid, p_addon text) returns boolean
language sql stable security definer set search_path = '' as $$
  select (not public.plans_enforced() and not public.always_paid_addon(p_addon))
    or exists (select 1 from public.outlets o where o.business_id = p_business and public.has_addon(o.id, p_addon));
$$;
grant execute on function public.business_has_addon(uuid, text) to authenticated, service_role;

create or replace function public.table_limit(p_outlet uuid) returns integer
language sql stable security definer set search_path = '' as $$
  select case when public.has_addon(p_outlet, 'unlimited_tables') then 500 else public.free_table_limit() end;
$$;

-- Birthday vouchers are part of CRM & vouchers.
create or replace function public.ensure_birthday_vouchers(p_member uuid) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  m record;
  v record;
  v_now timestamp := now() at time zone 'Asia/Kuala_Lumpur';
  n integer := 0;
begin
  select * into m from public.members where id = p_member;
  if m.id is null or m.birthday is null or extract(month from m.birthday) <> extract(month from v_now) then
    return 0;
  end if;
  if not public.business_has_addon(m.business_id, 'crm_vouchers') then return 0; end if;
  for v in select * from public.vouchers where business_id = m.business_id and source = 'birthday' and active loop
    if not exists (
      select 1 from public.member_vouchers mv
      where mv.member_id = m.id and mv.voucher_id = v.id
        and extract(year from mv.issued_at at time zone 'Asia/Kuala_Lumpur') = extract(year from v_now)
    ) then
      perform public.issue_voucher(m.id, v.id);
      n := n + 1;
    end if;
  end loop;
  return n;
end $$;
revoke execute on function public.ensure_birthday_vouchers(uuid) from public, anon, authenticated;
grant execute on function public.ensure_birthday_vouchers(uuid) to service_role;

-- ===== 20261212000023_queue_displays.sql =====
-- Queue number display: a TV or tablet at the counter, paired by a secret
-- link (no staff login, like kitchen screens). It shows order numbers being
-- prepared and ready to collect. Read by the server only (service role).

create table public.queue_displays (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  outlet_id uuid not null references public.outlets (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 40),
  -- all: every order · counter: counter/takeaway and self-pickup only (no table orders)
  show text not null default 'all' check (show in ('all', 'counter')),
  token text not null unique default public.new_qr_token(),
  created_at timestamptz not null default now(),
  last_seen_at timestamptz
);
create index queue_displays_outlet_idx on public.queue_displays (outlet_id);

create trigger queue_displays_tenant before insert or update on public.queue_displays
  for each row execute function public.check_menu_tenant();

alter table public.queue_displays enable row level security;
create policy queue_displays_select on public.queue_displays for select to authenticated
  using (public.can_access_outlet(business_id, outlet_id));
create policy queue_displays_write on public.queue_displays for all to authenticated
  using (public.has_business_role(business_id, '{owner,manager}') and public.can_access_outlet(business_id, outlet_id))
  with check (public.has_business_role(business_id, '{owner,manager}') and public.can_access_outlet(business_id, outlet_id));
revoke all on public.queue_displays from anon;
grant select, delete on public.queue_displays to authenticated;
grant insert (business_id, outlet_id, name, show) on public.queue_displays to authenticated;
grant update (name, show) on public.queue_displays to authenticated;

-- ===== 20261213000024_crew.sql =====
-- AOMI Crew: the AOMI team logs in at /crew (not the café login). The founder
-- has full access and creates crew logins (crew ID + temporary password),
-- choosing exactly what each crew member may do. Server only (service role).

alter table public.platform_admins
  add column is_founder boolean not null default false,
  -- Tick boxes: view, plans, features, suspend, notes, audit, pricing. The founder has everything.
  add column permissions text[] not null default '{view}',
  add column display_name text check (char_length(display_name) <= 60),
  -- Short login name, e.g. "ali" (crew created by the founder). Null for logins that use an email.
  add column crew_id text unique check (crew_id ~ '^[a-z0-9][a-z0-9._-]{2,29}$'),
  add column disabled_at timestamptz,
  add column must_change_password boolean not null default false,
  add column failed_logins integer not null default 0,
  add column locked_until timestamptz,
  add column last_login_at timestamptz;

alter table public.platform_admins add constraint platform_admins_permissions_check
  check (permissions <@ array['view', 'plans', 'features', 'suspend', 'notes', 'audit', 'pricing']::text[]);

-- Existing team: super admins become founders (full access); support and viewer keep what they could do.
update public.platform_admins set is_founder = true, permissions = array['view', 'plans', 'features', 'suspend', 'notes', 'audit', 'pricing'] where role = 'super';
update public.platform_admins set permissions = array['view', 'plans', 'features', 'suspend', 'notes', 'audit'] where role = 'support';
update public.platform_admins set permissions = array['view'] where role = 'viewer';

-- The old role column is kept for history but no longer decides access.
alter table public.platform_admins alter column role set default 'viewer';

-- ===== 20261214000025_feedback.sql =====
-- Customer feedback after payment, with a link to the cafe's Google review page.
-- Customers rate 1–5 stars from their phone (table QR page after paying, or a
-- counter feedback link). Happy customers are invited to post on Google; anyone
-- can leave a private note for the owner. Written by the server only.

alter table public.outlets add column google_review_url text
  check (google_review_url is null or (google_review_url ~ '^https://[^[:space:]]+$' and char_length(google_review_url) between 12 and 300));
grant update (google_review_url) on public.outlets to authenticated;

create table public.feedback (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  outlet_id uuid not null references public.outlets (id) on delete cascade,
  bill_id uuid references public.bills (id) on delete set null,
  table_label text check (char_length(table_label) <= 40),
  rating integer not null check (rating between 1 and 5),
  comment text not null default '' check (char_length(comment) <= 500),
  contact text not null default '' check (char_length(contact) <= 80),
  -- table: from the table QR page after paying · link: the counter feedback link
  source text not null check (source in ('table', 'link')),
  opened_google boolean not null default false,
  created_at timestamptz not null default now()
);
create index feedback_outlet_idx on public.feedback (outlet_id, created_at desc);
create unique index feedback_bill_once on public.feedback (bill_id) where bill_id is not null;

alter table public.feedback enable row level security;
create policy feedback_select on public.feedback for select to authenticated
  using (public.can_access_outlet(business_id, outlet_id));
revoke all on public.feedback from anon, authenticated;
grant select on public.feedback to authenticated;

-- Server only: save a rating (one per bill; at most 30 per outlet in 10 minutes).
create function public.submit_feedback(p_outlet uuid, p_bill uuid, p_table_label text, p_rating integer, p_comment text, p_contact text, p_source text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_business uuid;
  v_id uuid;
begin
  select business_id into v_business from public.outlets where id = p_outlet;
  if v_business is null then raise exception 'Unknown outlet' using errcode = 'P0001'; end if;
  if p_bill is not null and not exists (select 1 from public.bills where id = p_bill and outlet_id = p_outlet) then
    raise exception 'Unknown bill' using errcode = 'P0001', hint = 'invalid';
  end if;
  if (select count(*) from public.feedback where outlet_id = p_outlet and created_at > now() - interval '10 minutes') >= 30 then
    raise exception 'Too many' using errcode = 'P0001', hint = 'rate';
  end if;
  insert into public.feedback (business_id, outlet_id, bill_id, table_label, rating, comment, contact, source)
  values (v_business, p_outlet, p_bill, nullif(left(btrim(coalesce(p_table_label, '')), 40), ''), p_rating,
          left(btrim(coalesce(p_comment, '')), 500), left(btrim(coalesce(p_contact, '')), 80), case when p_source = 'table' then 'table' else 'link' end)
  on conflict (bill_id) where bill_id is not null do update set
    rating = excluded.rating,
    comment = case when excluded.comment <> '' then excluded.comment else public.feedback.comment end,
    contact = case when excluded.contact <> '' then excluded.contact else public.feedback.contact end
  returning id into v_id;
  return v_id;
end $$;
revoke execute on function public.submit_feedback(uuid, uuid, text, integer, text, text, text) from public, anon, authenticated;
grant execute on function public.submit_feedback(uuid, uuid, text, integer, text, text, text) to service_role;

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

-- ===== 20261216000027_owner_voice.sql =====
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

-- ===== 20261217000028_owner_portal.sql =====
-- AOMI Backend Portal: owners log in with their phone number and a password.
-- The phone number lives on the profile (one account per number). Owners who
-- sign up with only a phone get a hidden "<id>@owner.aomi.invalid" login email.
-- The phone is set by the server (service role) only, after checking it's free.

alter table public.profiles
  add column phone text unique check (phone ~ '^\+[1-9][0-9]{7,14}$');

-- Users may still change their own name and language, but never the phone.
revoke update on public.profiles from authenticated;
grant update (display_name, locale) on public.profiles to authenticated;

-- ===== 20261218000029_cafe_tablets.sql =====
-- Café tablets: the owner pairs a tablet once from the Backend Portal; staff
-- then sign in on it by tapping their name and typing their PIN. The PIN
-- check and sign-in run on the server (service role); a PIN session never
-- opens the Backend Portal. Staff PINs are set by the owner and are unique
-- within a business (so no one can learn the manager PIN by sharing it).

create table public.cafe_devices (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  outlet_id uuid not null references public.outlets (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 40),
  -- Pairing link secret (the tablet keeps it in a cookie).
  token text not null unique default (replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '')),
  created_at timestamptz not null default now(),
  last_seen_at timestamptz
);
create index cafe_devices_outlet_idx on public.cafe_devices (outlet_id);
alter table public.cafe_devices enable row level security;
revoke all on public.cafe_devices from anon;
grant select, insert, delete on public.cafe_devices to authenticated;
create policy cafe_devices_owner on public.cafe_devices for all to authenticated
  using (public.has_business_role(business_id, '{owner}') and public.can_access_outlet(business_id, outlet_id))
  with check (public.has_business_role(business_id, '{owner}') and public.can_access_outlet(business_id, outlet_id));

-- Is this PIN already someone else's in the business?
create function public.pin_in_use(p_business uuid, p_user uuid, p_pin text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.business_members
    where business_id = p_business and user_id <> p_user and pin_hash is not null and pin_hash = public.pin_digest(pin_salt, p_pin)
  );
$$;
revoke execute on function public.pin_in_use(uuid, uuid, text) from public, anon, authenticated;

-- The owner sets (or clears, with null) any team member's PIN, their own included.
create function public.set_staff_pin(p_business uuid, p_user uuid, p_pin text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_salt text := replace(gen_random_uuid()::text, '-', '');
begin
  if not public.has_business_role(p_business, '{owner}') then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if p_pin is not null and p_pin !~ '^[0-9]{4,6}$' then
    raise exception 'PIN must be 4 to 6 digits' using errcode = 'P0001', hint = 'pinFormat';
  end if;
  if p_pin is not null and public.pin_in_use(p_business, p_user, p_pin) then
    raise exception 'PIN already used' using errcode = 'P0001', hint = 'pinTaken';
  end if;
  update public.business_members
  set pin_salt = case when p_pin is null then null else v_salt end,
      pin_hash = case when p_pin is null then null else public.pin_digest(v_salt, p_pin) end
  where business_id = p_business and user_id = p_user;
  if not found then raise exception 'Unknown staff' using errcode = 'P0001'; end if;
end $$;
grant execute on function public.set_staff_pin(uuid, uuid, text) to authenticated;

-- Owners and managers setting their own PIN: same rule.
create or replace function public.set_my_pin(p_business uuid, p_pin text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_salt text := replace(gen_random_uuid()::text, '-', '');
begin
  if not public.has_business_role(p_business, '{owner,manager}') then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if p_pin is null or p_pin !~ '^[0-9]{4,6}$' then
    raise exception 'PIN must be 4 to 6 digits' using errcode = 'P0001', hint = 'pinFormat';
  end if;
  if public.pin_in_use(p_business, auth.uid(), p_pin) then
    raise exception 'PIN already used' using errcode = 'P0001', hint = 'pinTaken';
  end if;
  update public.business_members set pin_salt = v_salt, pin_hash = public.pin_digest(v_salt, p_pin)
  where business_id = p_business and user_id = auth.uid();
end $$;

-- Which team members have a PIN (owners only; never the hashes).
create function public.staff_pins(p_business uuid) returns table (user_id uuid, has_pin boolean)
language sql stable security definer set search_path = '' as $$
  select m.user_id, m.pin_hash is not null from public.business_members m
  where m.business_id = p_business and public.has_business_role(p_business, '{owner}');
$$;
grant execute on function public.staff_pins(uuid) to authenticated;

-- ===== 20261219000030_portal_ids.sql =====
-- Login rework (2 Dec 2026): the café logs in with the business email; the
-- Backend Portal opens with a personal ID + PIN (owner, or a manager). The
-- owner creates their Owner ID at first portal visit and gives staff IDs.
-- Café screens run on the business login, so a PIN typed for a void/removal
-- is always checked (the owner's login alone no longer approves it).

alter table public.business_members
  add column staff_code text check (staff_code ~ '^[a-z0-9][a-z0-9._-]{1,19}$');
create unique index business_members_staff_code_idx on public.business_members (business_id, staff_code) where staff_code is not null;
grant select (staff_code) on public.business_members to authenticated;

-- The owner sets a team member's ID and (optionally) PIN; their own too.
create function public.set_staff_login(p_business uuid, p_user uuid, p_code text, p_pin text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_code text := lower(btrim(coalesce(p_code, '')));
  v_salt text := replace(gen_random_uuid()::text, '-', '');
begin
  if not public.has_business_role(p_business, '{owner}') then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if v_code !~ '^[a-z0-9][a-z0-9._-]{1,19}$' then
    raise exception 'Bad ID' using errcode = 'P0001', hint = 'codeFormat';
  end if;
  if exists (select 1 from public.business_members where business_id = p_business and staff_code = v_code and user_id <> p_user) then
    raise exception 'ID taken' using errcode = 'P0001', hint = 'codeTaken';
  end if;
  if p_pin is not null then
    if p_pin !~ '^[0-9]{4,6}$' then raise exception 'Bad PIN' using errcode = 'P0001', hint = 'pinFormat'; end if;
    if public.pin_in_use(p_business, p_user, p_pin) then raise exception 'PIN taken' using errcode = 'P0001', hint = 'pinTaken'; end if;
  end if;
  update public.business_members
  set staff_code = v_code,
      pin_salt = case when p_pin is null then pin_salt else v_salt end,
      pin_hash = case when p_pin is null then pin_hash else public.pin_digest(v_salt, p_pin) end
  where business_id = p_business and user_id = p_user;
  if not found then raise exception 'Unknown staff' using errcode = 'P0001'; end if;
end $$;
grant execute on function public.set_staff_login(uuid, uuid, text, text) to authenticated;

-- A typed PIN is always checked; with no PIN, owners and managers approve on their own login.
create or replace function public.approve_action(p_business uuid, p_pin text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_approver uuid;
begin
  if p_pin is null or p_pin = '' then
    if public.has_business_role(p_business, '{owner,manager}') then return v_uid; end if;
    raise exception 'Manager PIN required' using errcode = 'P0001', hint = 'pinRequired';
  end if;
  if (select count(*) from public.pin_attempts
      where business_id = p_business and user_id = v_uid and not ok and at > now() - interval '10 minutes') >= 5 then
    raise exception 'Too many wrong PINs' using errcode = 'P0001', hint = 'pinLocked';
  end if;
  if not exists (select 1 from public.business_members where business_id = p_business and role in ('owner', 'manager') and pin_hash is not null) then
    raise exception 'No manager PIN set' using errcode = 'P0001', hint = 'noManagerPin';
  end if;
  select user_id into v_approver from public.business_members
  where business_id = p_business and role in ('owner', 'manager') and pin_hash = public.pin_digest(pin_salt, p_pin)
  limit 1;
  insert into public.pin_attempts (business_id, user_id, ok) values (p_business, v_uid, v_approver is not null);
  return v_approver;
end $$;

-- ===== 20261220000031_table_passes.sql =====
-- Timed table QR codes: staff print a QR for a table that works for a few
-- hours, a day, or until the bill is paid. Printing a new one ends the
-- table's previous timed QR. The outlet can also switch the permanent table
-- QR codes off (features.permanentQr = false) so only fresh prints work.

create table public.table_passes (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  outlet_id uuid not null references public.outlets (id) on delete cascade,
  table_id uuid not null references public.dining_tables (id) on delete cascade,
  token text not null unique default public.new_qr_token(),
  expires_at timestamptz not null,
  -- Also ends once the table's bill is paid (and nothing ordered since is unpaid).
  until_paid boolean not null default false,
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  ended_at timestamptz
);
create index table_passes_table_idx on public.table_passes (table_id, created_at desc);
alter table public.table_passes enable row level security;
revoke all on public.table_passes from anon;
grant select on public.table_passes to authenticated;
create policy table_passes_select on public.table_passes for select to authenticated
  using (public.can_access_outlet(business_id, outlet_id));

-- Is this pass still good? (ended, past its time, or its bill was paid)
create function public.table_pass_expired(p public.table_passes) returns boolean
language sql stable security definer set search_path = '' as $$
  select p.ended_at is not null
    or p.expires_at <= now()
    or (p.until_paid
        and exists (
          select 1 from public.bills b join public.dining_tables t on t.id = p.table_id
          where b.outlet_id = p.outlet_id and b.table_label = t.label and b.voided_at is null and b.paid_at > p.created_at)
        and not exists (
          select 1 from public.order_lines l join public.orders o on o.id = l.order_id
          where o.table_id = p.table_id and o.cancelled_at is null and l.bill_id is null and o.created_at > p.created_at));
$$;

-- Staff print a timed QR (1–48 hours; "until paid" also ends at payment). Ends the table's earlier timed QR.
create function public.create_table_pass(p_table uuid, p_hours integer, p_until_paid boolean default false)
returns table (token text, expires_at timestamptz)
language plpgsql security definer set search_path = '' as $$
declare
  t record;
begin
  select * into t from public.dining_tables where id = p_table;
  if t.id is null then raise exception 'Unknown table' using errcode = 'P0001'; end if;
  perform public.require_cashier(t.business_id, t.outlet_id);
  if p_hours is null or p_hours < 1 or p_hours > 48 then raise exception 'Bad duration' using errcode = 'P0001', hint = 'hours'; end if;
  update public.table_passes set ended_at = now() where table_id = p_table and ended_at is null;
  return query
    insert into public.table_passes (business_id, outlet_id, table_id, expires_at, until_paid)
    values (t.business_id, t.outlet_id, p_table, now() + make_interval(hours => p_hours), coalesce(p_until_paid, false))
    returning table_passes.token, table_passes.expires_at;
end $$;
grant execute on function public.create_table_pass(uuid, integer, boolean) to authenticated;

-- "End now": the table's timed QR stops working.
create function public.end_table_passes(p_table uuid) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  t record;
  n integer;
begin
  select * into t from public.dining_tables where id = p_table;
  if t.id is null then raise exception 'Unknown table' using errcode = 'P0001'; end if;
  perform public.require_cashier(t.business_id, t.outlet_id);
  update public.table_passes set ended_at = now() where table_id = p_table and ended_at is null;
  get diagnostics n = row_count;
  return n;
end $$;
grant execute on function public.end_table_passes(uuid) to authenticated;

-- Customer link → table (server only). expired = the QR no longer takes orders.
create function public.resolve_table_token(p_token text)
returns table (table_id uuid, outlet_id uuid, label text, timed boolean, expires_at timestamptz, until_paid boolean, expired boolean)
language plpgsql stable security definer set search_path = '' as $$
begin
  return query
    select t.id, t.outlet_id, t.label, false, null::timestamptz, false,
           coalesce((o.features ->> 'permanentQr')::boolean, true) = false
    from public.dining_tables t join public.outlets o on o.id = t.outlet_id
    where t.qr_token = p_token;
  if found then return; end if;
  return query
    select t.id, t.outlet_id, t.label, true, p.expires_at, p.until_paid, public.table_pass_expired(p)
    from public.table_passes p join public.dining_tables t on t.id = p.table_id
    where p.token = p_token;
end $$;
revoke execute on function public.resolve_table_token(text) from public, anon, authenticated;
grant execute on function public.resolve_table_token(text) to service_role;
revoke execute on function public.table_pass_expired(public.table_passes) from public, anon;

-- ===== 20261221000032_kiosks.sql =====
-- Self-order kiosk: a tablet at the counter (paired by a secret link, no
-- staff login) where customers order on their own and pay at the counter.
-- Kiosk orders are numbered K001… and each becomes its own counter bill
-- ("K012 · Ali"), so the cashier takes payment and the kitchen and queue
-- display see them like any counter order.

create table public.kiosks (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  outlet_id uuid not null references public.outlets (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 40),
  token text not null unique default public.new_qr_token(),
  created_at timestamptz not null default now(),
  last_seen_at timestamptz
);
create index kiosks_outlet_idx on public.kiosks (outlet_id);
create trigger kiosks_tenant before insert or update on public.kiosks
  for each row execute function public.check_menu_tenant();
alter table public.kiosks enable row level security;
create policy kiosks_select on public.kiosks for select to authenticated
  using (public.can_access_outlet(business_id, outlet_id));
create policy kiosks_write on public.kiosks for all to authenticated
  using (public.has_business_role(business_id, '{owner,manager}') and public.can_access_outlet(business_id, outlet_id))
  with check (public.has_business_role(business_id, '{owner,manager}') and public.can_access_outlet(business_id, outlet_id));
revoke all on public.kiosks from anon;
grant select, delete on public.kiosks to authenticated;
grant insert (business_id, outlet_id, name) on public.kiosks to authenticated;
grant update (name) on public.kiosks to authenticated;

alter table public.orders drop constraint orders_source_check;
alter table public.orders add constraint orders_source_check check (source in ('qr', 'pos', 'kiosk'));

-- create_order: kiosk orders get a K number and their own bill label.
create or replace function public.create_order(
  p_outlet uuid,
  p_table uuid,
  p_table_label text,
  p_source text,
  p_customer_name text,
  p_session uuid,
  p_created_by uuid,
  p_lines jsonb
) returns table (order_id uuid, order_no text)
language plpgsql security definer set search_path = '' as $$
declare
  v_business uuid;
  v_label text := p_table_label;
  v_line jsonb;
  v_item record;
  v_pos integer := 0;
  v_sub integer := 0;
  v_id uuid;
  v_no text;
begin
  select business_id into v_business from public.outlets where id = p_outlet;
  if v_business is null then raise exception 'Unknown outlet' using errcode = 'P0001'; end if;
  if jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) not between 1 and 30 then
    raise exception 'Order must have 1 to 30 lines' using errcode = 'P0001', hint = 'lines';
  end if;
  if p_table is not null then
    select label into v_label from public.dining_tables where id = p_table and outlet_id = p_outlet;
    if v_label is null then raise exception 'Unknown table' using errcode = 'P0001'; end if;
  end if;
  if p_source <> 'kiosk' and (v_label is null or char_length(btrim(v_label)) = 0) then
    raise exception 'Missing table' using errcode = 'P0001';
  end if;
  -- Spam guard for public QR orders: 10 orders per table per 10 minutes.
  if p_source = 'qr' and (
    select count(*) from public.orders
    where outlet_id = p_outlet and table_id = p_table and created_at > now() - interval '10 minutes'
  ) >= 10 then
    raise exception 'Too many orders' using errcode = 'P0001', hint = 'rate';
  end if;
  -- Kiosks: 30 orders per outlet per 10 minutes.
  if p_source = 'kiosk' and (
    select count(*) from public.orders
    where outlet_id = p_outlet and source = 'kiosk' and created_at > now() - interval '10 minutes'
  ) >= 30 then
    raise exception 'Too many orders' using errcode = 'P0001', hint = 'rate';
  end if;

  v_no := (case p_source when 'qr' then 'Q' when 'kiosk' then 'K' else 'C' end) || lpad(public.next_daily_number(p_outlet, 'order')::text, 3, '0');
  if p_source = 'kiosk' then
    v_label := left(v_no || coalesce(' · ' || nullif(btrim(coalesce(p_customer_name, '')), ''), ''), 40);
  end if;

  insert into public.orders (business_id, outlet_id, table_id, table_label, order_no, source, customer_name, customer_session, subtotal, created_by)
  values (
    v_business, p_outlet, p_table, btrim(v_label), v_no,
    p_source, nullif(btrim(coalesce(p_customer_name, '')), ''), p_session, 0, p_created_by
  )
  returning id, orders.order_no into v_id, v_no;

  for v_line in select * from jsonb_array_elements(p_lines) loop
    select id, name, name_ms, name_zh, sold_out into v_item
      from public.menu_items where id = (v_line ->> 'itemId')::uuid and outlet_id = p_outlet;
    if v_item.id is null then
      raise exception 'Item not on this menu' using errcode = 'P0001', hint = 'item';
    end if;
    if v_item.sold_out then
      raise exception 'Item sold out' using errcode = 'P0001', hint = 'soldout:' || v_item.id;
    end if;
    v_pos := v_pos + 1;
    insert into public.order_lines (order_id, business_id, outlet_id, item_id, position, name, name_ms, name_zh, options, note, unit_price, qty)
    values (
      v_id, v_business, p_outlet, v_item.id, v_pos, v_item.name, v_item.name_ms, v_item.name_zh,
      coalesce(v_line -> 'options', '[]'), left(coalesce(v_line ->> 'note', ''), 120),
      (v_line ->> 'unitPrice')::integer, (v_line ->> 'qty')::integer
    );
    v_sub := v_sub + (v_line ->> 'unitPrice')::integer * (v_line ->> 'qty')::integer;
  end loop;

  update public.orders set subtotal = v_sub where id = v_id;
  return query select v_id, v_no;
end $$;

-- ===== 20261222000033_stripe_billing.sql =====
-- AOMI subscriptions through Stripe (owners pay AOMI for All-in Pro and
-- add-ons). Stripe Checkout takes the card; Stripe's webhook tells the server
-- (service role) about trials, renewals, failed payments and cancellations,
-- which become outlet_addons rows. Pay-at-table stays a separate gateway.

alter table public.businesses add column stripe_customer_id text unique;

alter table public.outlet_addons
  add column stripe_subscription_id text unique,
  add column cancel_at_period_end boolean not null default false;

-- Each Stripe event is handled once (Stripe may send it again).
create table public.billing_events (
  id text primary key,
  type text not null,
  received_at timestamptz not null default now()
);
alter table public.billing_events enable row level security;
revoke all on public.billing_events from anon, authenticated;

-- AOMI update: Counter — shift in/out and cash in/out with staff PIN (safe to run again).
-- Paste into Supabase → SQL Editor → New query → Run.

-- Counter: shifts belong to a staff member. Shift in / shift out / cash in /
-- cash out are confirmed with that person's PIN (PINs are unique per
-- business, so the PIN says who it is). Wrong PINs count toward the usual
-- lockout (5 per 10 minutes on this login).

alter table public.shifts
  add column if not exists staff_id uuid references auth.users (id) on delete set null,
  add column if not exists closed_staff_id uuid references auth.users (id) on delete set null;
alter table public.cash_movements
  add column if not exists staff_id uuid references auth.users (id) on delete set null;

-- The team member whose PIN this is (owner / manager / cashier / waiter with access to the outlet), or null.
create or replace function public.staff_for_pin(p_business uuid, p_outlet uuid, p_pin text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_staff uuid;
begin
  if (select count(*) from public.pin_attempts
      where business_id = p_business and user_id = auth.uid() and not ok and at > now() - interval '10 minutes') >= 5 then
    raise exception 'Too many wrong PINs' using errcode = 'P0001', hint = 'pinLocked';
  end if;
  if coalesce(p_pin, '') ~ '^[0-9]{4,6}$' then
    select m.user_id into v_staff from public.business_members m
    where m.business_id = p_business and m.pin_hash is not null and m.pin_hash = public.pin_digest(m.pin_salt, p_pin)
      and m.role in ('owner', 'manager', 'cashier', 'waiter')
      and (m.outlet_ids is null or p_outlet = any (m.outlet_ids))
    limit 1;
  end if;
  insert into public.pin_attempts (business_id, user_id, ok) values (p_business, auth.uid(), v_staff is not null);
  return v_staff;
end $$;
revoke execute on function public.staff_for_pin(uuid, uuid, text) from public, anon, authenticated;

-- Shift in: PIN + counted opening cash. {shiftId} or {error: 'pinWrong'}.
create or replace function public.shift_in(p_outlet uuid, p_opening_cash integer, p_pin text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_business uuid;
  v_staff uuid;
  v_id uuid;
begin
  select business_id into v_business from public.outlets where id = p_outlet;
  if v_business is null then raise exception 'Unknown outlet' using errcode = 'P0001'; end if;
  perform public.require_cashier(v_business, p_outlet);
  if exists (select 1 from public.shifts where outlet_id = p_outlet and closed_at is null) then
    raise exception 'A shift is already open' using errcode = 'P0001', hint = 'shiftOpen';
  end if;
  v_staff := public.staff_for_pin(v_business, p_outlet, p_pin);
  if v_staff is null then return jsonb_build_object('error', 'pinWrong'); end if;
  v_id := public.open_shift(p_outlet, p_opening_cash);
  update public.shifts set staff_id = v_staff where id = v_id;
  return jsonb_build_object('shiftId', v_id);
end $$;

-- Cash in / out: amount, remark and PIN. null = done, else an error code.
create or replace function public.cash_move(p_shift uuid, p_kind text, p_amount integer, p_reason text, p_pin text) returns text
language plpgsql security definer set search_path = '' as $$
declare
  s record;
  v_staff uuid;
begin
  select * into s from public.shifts where id = p_shift;
  if s.id is null then raise exception 'Unknown shift' using errcode = 'P0001'; end if;
  perform public.require_cashier(s.business_id, s.outlet_id);
  if s.closed_at is not null then raise exception 'Shift is closed' using errcode = 'P0001', hint = 'shiftClosed'; end if;
  if p_kind not in ('in', 'out') or p_amount is null or p_amount < 1 then raise exception 'Bad amount' using errcode = 'P0001', hint = 'amount'; end if;
  if char_length(btrim(coalesce(p_reason, ''))) = 0 then raise exception 'Remark required' using errcode = 'P0001', hint = 'reason'; end if;
  v_staff := public.staff_for_pin(s.business_id, s.outlet_id, p_pin);
  if v_staff is null then return 'pinWrong'; end if;
  insert into public.cash_movements (shift_id, business_id, outlet_id, kind, amount, reason, created_by, staff_id)
  values (p_shift, s.business_id, s.outlet_id, p_kind, p_amount, left(btrim(p_reason), 120), auth.uid(), v_staff);
  return null;
end $$;

-- Shift out: PIN + counted cash. The shift summary, or {error: 'pinWrong'}.
create or replace function public.shift_out(p_shift uuid, p_counted integer, p_note text, p_pin text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  s record;
  v_staff uuid;
begin
  select * into s from public.shifts where id = p_shift;
  if s.id is null then raise exception 'Unknown shift' using errcode = 'P0001'; end if;
  perform public.require_cashier(s.business_id, s.outlet_id);
  if s.closed_at is not null then raise exception 'Shift is closed' using errcode = 'P0001', hint = 'shiftClosed'; end if;
  v_staff := public.staff_for_pin(s.business_id, s.outlet_id, p_pin);
  if v_staff is null then return jsonb_build_object('error', 'pinWrong'); end if;
  perform public.close_shift(p_shift, p_counted, coalesce(p_note, ''));
  update public.shifts set closed_staff_id = v_staff where id = p_shift;
  return public.shift_summary(p_shift);
end $$;

do $$
declare f text;
begin
  foreach f in array array['shift_in(uuid, integer, text)', 'cash_move(uuid, text, integer, text, text)', 'shift_out(uuid, integer, text, text)'] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

-- AOMI update: AOMI AI question log + daily limit (safe to run again).
-- Paste into Supabase → SQL Editor → New query → Run.

-- AOMI AI: the owner help chat. Every question is logged (for the daily limit
-- per business and for AOMI Crew's "top questions"); only the server (service
-- role) writes and reads it.
create table if not exists public.ai_questions (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  outlet_id uuid references public.outlets (id) on delete set null,
  user_id uuid references auth.users (id) on delete set null,
  question text not null check (char_length(question) between 1 and 1000),
  screen text not null default '',
  -- The answer said it couldn't help, or the owner tapped "Ask AOMI team".
  handoff boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists ai_questions_business_day_idx on public.ai_questions (business_id, created_at desc);
create index if not exists ai_questions_recent_idx on public.ai_questions (created_at desc);
alter table public.ai_questions enable row level security;
revoke all on public.ai_questions from anon, authenticated;

-- Log a question if the business is still under today's limit (outlet's local day).
create or replace function public.ai_take_question(p_outlet uuid, p_user uuid, p_question text, p_screen text, p_limit integer)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_business uuid;
  v_tz text;
  v_used integer;
  v_id uuid;
begin
  select o.business_id, o.timezone into v_business, v_tz from public.outlets o where o.id = p_outlet;
  if v_business is null then
    return jsonb_build_object('ok', false, 'error', 'outlet');
  end if;
  perform pg_advisory_xact_lock(hashtext('ai_questions:' || v_business::text));
  select count(*) into v_used from public.ai_questions q
  where q.business_id = v_business
    and (q.created_at at time zone coalesce(v_tz, 'Asia/Kuala_Lumpur'))::date = (now() at time zone coalesce(v_tz, 'Asia/Kuala_Lumpur'))::date;
  if v_used >= p_limit then
    return jsonb_build_object('ok', false, 'error', 'limit', 'used', v_used);
  end if;
  insert into public.ai_questions (business_id, outlet_id, user_id, question, screen)
  values (v_business, p_outlet, p_user, left(p_question, 1000), left(coalesce(p_screen, ''), 120))
  returning id into v_id;
  return jsonb_build_object('ok', true, 'id', v_id, 'used', v_used + 1);
end $$;
revoke execute on function public.ai_take_question(uuid, uuid, text, text, integer) from public, anon, authenticated;

-- ===================================================================== pop-ups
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

-- ===== 20261226000037_more_languages.sql =====
-- Thai, Indonesian and Vietnamese names next to English / Malay / Chinese.
-- Empty = fall back (Indonesian → Malay → English; Thai / Vietnamese → English).
-- Option groups (JSON on the item) simply carry name_th / name_id / name_vi keys.
alter table public.menu_categories
  add column if not exists name_th text not null default '' check (char_length(name_th) <= 60),
  add column if not exists name_id text not null default '' check (char_length(name_id) <= 60),
  add column if not exists name_vi text not null default '' check (char_length(name_vi) <= 60);

alter table public.menu_items
  add column if not exists name_th text not null default '' check (char_length(name_th) <= 80),
  add column if not exists name_id text not null default '' check (char_length(name_id) <= 80),
  add column if not exists name_vi text not null default '' check (char_length(name_vi) <= 80);

alter table public.promotions
  add column if not exists name_th text not null default '' check (char_length(name_th) <= 40),
  add column if not exists name_id text not null default '' check (char_length(name_id) <= 40),
  add column if not exists name_vi text not null default '' check (char_length(name_vi) <= 40);

alter table public.popups
  add column if not exists title_th text not null default '' check (char_length(title_th) <= 60),
  add column if not exists title_id text not null default '' check (char_length(title_id) <= 60),
  add column if not exists title_vi text not null default '' check (char_length(title_vi) <= 60),
  add column if not exists body_th text not null default '' check (char_length(body_th) <= 300),
  add column if not exists body_id text not null default '' check (char_length(body_id) <= 300),
  add column if not exists body_vi text not null default '' check (char_length(body_vi) <= 300),
  add column if not exists button_text_th text not null default '' check (char_length(button_text_th) <= 30),
  add column if not exists button_text_id text not null default '' check (char_length(button_text_id) <= 30),
  add column if not exists button_text_vi text not null default '' check (char_length(button_text_vi) <= 30);

-- Owners and staff may pick the new languages as their screen language.
alter table public.profiles drop constraint if exists profiles_locale_check;
alter table public.profiles add constraint profiles_locale_check check (locale in ('en', 'ms', 'zh', 'th', 'id', 'vi'));
alter table public.businesses drop constraint if exists businesses_default_locale_check;
alter table public.businesses add constraint businesses_default_locale_check check (default_locale in ('en', 'ms', 'zh', 'th', 'id', 'vi'));

-- Bulk upload: also the Thai / Indonesian / Vietnamese name columns.
create or replace function public.import_menu_items(p_outlet uuid, p_items jsonb) returns integer
language plpgsql security invoker set search_path = '' as $$
declare
  v_business uuid;
  v_item jsonb;
  v_cat uuid;
  v_sort integer;
  v_cat_sort integer;
  v_count integer := 0;
begin
  select business_id into v_business from public.outlets where id = p_outlet;
  if v_business is null or not public.has_business_role(v_business, '{owner,manager}') then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) > 1000 then
    raise exception 'Too many items' using errcode = '22023';
  end if;
  select coalesce(max(sort), 0) into v_sort from public.menu_items where outlet_id = p_outlet;
  select coalesce(max(sort), 0) into v_cat_sort from public.menu_categories where outlet_id = p_outlet;
  for v_item in select * from jsonb_array_elements(p_items) loop
    select id into v_cat from public.menu_categories
      where outlet_id = p_outlet and lower(name) = lower(btrim(coalesce(v_item ->> 'category', 'Main')));
    if v_cat is null then
      v_cat_sort := v_cat_sort + 1;
      insert into public.menu_categories (business_id, outlet_id, name, sort)
      values (v_business, p_outlet, btrim(coalesce(nullif(v_item ->> 'category', ''), 'Main')), v_cat_sort)
      returning id into v_cat;
    end if;
    v_sort := v_sort + 1;
    insert into public.menu_items (business_id, outlet_id, category_id, name, name_ms, name_zh, name_th, name_id, name_vi, description, price, sold_out, option_groups, sort)
    values (
      v_business, p_outlet, v_cat,
      btrim(v_item ->> 'name'),
      coalesce(v_item ->> 'name_ms', ''),
      coalesce(v_item ->> 'name_zh', ''),
      coalesce(v_item ->> 'name_th', ''),
      coalesce(v_item ->> 'name_id', ''),
      coalesce(v_item ->> 'name_vi', ''),
      coalesce(v_item ->> 'description', ''),
      (v_item ->> 'price')::integer,
      coalesce((v_item ->> 'soldOut')::boolean, false),
      coalesce(v_item -> 'optionGroups', '[]'),
      v_sort
    );
    v_count := v_count + 1;
  end loop;
  return v_count;
end $$;

-- ===== Part 2: Baht, rupiah and dong (currencies + tax name) =====

-- Baht, rupiah and dong (12 Dec 2026).
-- Amounts stay integers in the currency's smallest unit: satang for THB,
-- whole rupiah (IDR) and whole dong (VND), which have no decimals.
-- AOMI's own subscription stays in RM or USD (businesses.billing_currency).

alter table public.outlets drop constraint if exists outlets_currency_check;
alter table public.outlets add constraint outlets_currency_check check (currency in ('MYR', 'USD', 'THB', 'IDR', 'VND'));

-- Tax name printed on bills and receipts: SST (Malaysia), VAT (Thailand, Vietnam), PB1 / PPN (Indonesia)...
alter table public.outlets add column if not exists tax_name text not null default 'SST'
  check (char_length(btrim(tax_name)) between 1 and 12);
grant update (tax_name) on public.outlets to authenticated;

-- Cash rounding step in minor units: 5 sen, 25 satang, Rp100, ₫1.000 (USD: none).
create or replace function public.cash_unit(p_currency text) returns integer
language sql immutable set search_path = '' as $$
  select case p_currency when 'MYR' then 5 when 'THB' then 25 when 'IDR' then 100 when 'VND' then 1000 else 1 end
$$;

-- Loyalty "points per unit": RM1 / USD1 / ฿1 = 100 minor units; Rp1.000 / ₫1.000 = 1000.
create or replace function public.points_unit(p_currency text) returns integer
language sql immutable set search_path = '' as $$
  select case p_currency when 'IDR' then 1000 when 'VND' then 1000 else 100 end
$$;

create or replace function public.calc_totals(p_subtotal integer, p_service_bp integer, p_sst_bp integer, p_cash_rounding boolean, p_currency text, p_is_cash boolean)
returns public.bill_totals
language plpgsql immutable set search_path = '' as $$
declare
  r public.bill_totals;
  before_rounding integer;
begin
  r.subtotal := p_subtotal;
  r.service_charge := public.div_round_half_up(p_subtotal::bigint * p_service_bp, 10000);
  r.sst := public.div_round_half_up((p_subtotal + r.service_charge)::bigint * p_sst_bp, 10000);
  before_rounding := r.subtotal + r.service_charge + r.sst;
  r.total := case when p_is_cash and p_cash_rounding
    then public.round_cash(before_rounding, public.cash_unit(p_currency))
    else before_rounding end;
  r.rounding := r.total - before_rounding;
  return r;
end $$;

create or replace function public.pay_bill_equal(
  p_client_ref uuid,
  p_outlet uuid,
  p_table_label text,
  p_methods text[]
) returns uuid[]
language plpgsql security definer set search_path = '' as $$
declare
  v_outlet record;
  v_n integer := coalesce(array_length(p_methods, 1), 0);
  v_method jsonb;
  v_is_cash boolean;
  v_group uuid := gen_random_uuid();
  v_ids uuid[] := '{}';
  v_first uuid;
  v_bill uuid;
  v_sub integer;
  v_whole public.bill_totals;
  v_s integer; v_c integer; v_t integer; v_before integer; v_total integer;
  v_items jsonb;
  v_order_nos text[];
  v_day text;
begin
  select * into v_outlet from public.outlets where id = p_outlet;
  if v_outlet.id is null then raise exception 'Unknown outlet' using errcode = 'P0001'; end if;
  perform public.require_cashier(v_outlet.business_id, p_outlet);
  perform pg_advisory_xact_lock(hashtext(p_outlet::text || p_client_ref::text));
  -- Replayed request: return the shares made the first time.
  select share_group into v_group from public.bills where outlet_id = p_outlet and client_ref = p_client_ref;
  if found then
    return (select array_agg(id order by share_no) from public.bills where share_group = v_group);
  end if;
  v_group := gen_random_uuid();
  if v_n < 2 or v_n > 20 then raise exception 'Split between 2 and 20 people' using errcode = 'P0001', hint = 'shares'; end if;
  for i in 1..v_n loop
    if not exists (select 1 from jsonb_array_elements(v_outlet.payment_methods) m where m ->> 'id' = p_methods[i] and (m ->> 'on')::boolean) then
      raise exception 'Payment method not available' using errcode = 'P0001', hint = 'method';
    end if;
  end loop;

  perform 1 from public.order_lines l join public.orders o on o.id = l.order_id
  where o.outlet_id = p_outlet and o.table_label = p_table_label and o.cancelled_at is null and l.bill_id is null
  for update of l;

  v_day := to_char(now() at time zone v_outlet.timezone, 'YYMMDD');
  for i in 1..v_n loop
    select m into v_method from jsonb_array_elements(v_outlet.payment_methods) m where m ->> 'id' = p_methods[i];
    v_is_cash := coalesce((v_method ->> 'cash')::boolean, false);
    v_bill := gen_random_uuid();
    insert into public.bills (id, business_id, outlet_id, receipt_no, table_label, split, method_id, method_name, is_cash, currency,
      service_bp, sst_bp, subtotal, service_charge, sst, rounding, total, order_nos, items, paid_by, share_group, share_no, share_count, client_ref)
    values (v_bill, v_outlet.business_id, p_outlet, v_day || '-' || lpad(public.next_daily_number(p_outlet, 'receipt')::text, 3, '0'),
      p_table_label, true, p_methods[i], coalesce(v_method ->> 'name', ''), v_is_cash, v_outlet.currency,
      v_outlet.service_charge_bp, v_outlet.sst_bp, 0, 0, 0, 0, 0, '{}', '[]', auth.uid(), v_group, i, v_n,
      case when i = 1 then p_client_ref end);
    v_ids := v_ids || v_bill;
    if i = 1 then
      v_first := v_bill;
      update public.order_lines l set bill_id = v_bill
      from public.orders o
      where o.id = l.order_id and o.outlet_id = p_outlet and o.table_label = p_table_label and o.cancelled_at is null and l.bill_id is null;
      if not exists (select 1 from public.order_lines where bill_id = v_bill) then
        raise exception 'Nothing to pay' using errcode = 'P0001', hint = 'empty';
      end if;
      select coalesce(sum(unit_price * qty), 0) into v_sub from public.order_lines where bill_id = v_bill;
      v_whole := public.calc_totals(v_sub, v_outlet.service_charge_bp, v_outlet.sst_bp, v_outlet.cash_rounding, v_outlet.currency, false);
      select array_agg(distinct o.order_no order by o.order_no) into v_order_nos
        from public.order_lines l join public.orders o on o.id = l.order_id where l.bill_id = v_bill;
      select coalesce(jsonb_agg(jsonb_build_object('name', g.name, 'name_zh', g.name_zh, 'options', g.options, 'unitPrice', g.unit_price, 'qty', g.qty) order by g.first_pos), '[]')
        into v_items
        from (select l.name, l.name_zh, l.options, l.unit_price, sum(l.qty) as qty, min(o.created_at::text || lpad(l.position::text, 4, '0')) as first_pos
              from public.order_lines l join public.orders o on o.id = l.order_id
              where l.bill_id = v_bill group by l.item_id, l.name, l.name_zh, l.options, l.unit_price) g;
    end if;
    v_s := public.even_part(v_whole.subtotal, v_n, 0, i);
    v_c := public.even_part(v_whole.service_charge, v_n, v_whole.subtotal % v_n, i);
    v_t := public.even_part(v_whole.sst, v_n, (v_whole.subtotal + v_whole.service_charge) % v_n, i);
    v_before := v_s + v_c + v_t;
    v_total := case when v_is_cash and v_outlet.cash_rounding
      then public.round_cash(v_before, public.cash_unit(v_outlet.currency)) else v_before end;
    update public.bills set subtotal = v_s, service_charge = v_c, sst = v_t, rounding = v_total - v_before, total = v_total,
      order_nos = v_order_nos, items = v_items
    where id = v_bill;
  end loop;
  return v_ids;
end $$;

create or replace function public.pay_bill_member(
  p_client_ref uuid,
  p_outlet uuid,
  p_table_label text,
  p_picks jsonb,
  p_split boolean,
  p_method text,
  p_cash_received integer,
  p_member uuid,
  p_voucher_code text
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_bill uuid;
  b record;
  o record;
  ls record;
  mv record;
  vt record;
  v_mv uuid;
  v_vname text;
  v_kind text;
  v_value integer;
  v_min integer := 0;
  v_member uuid := p_member;
  v_disc integer := 0;
  v_tot public.bill_totals;
  v_points integer := 0;
  v_stamps integer := 0;
  v_reward record;
begin
  select * into o from public.outlets where id = p_outlet;
  if o.id is null then raise exception 'Unknown outlet' using errcode = 'P0001'; end if;
  perform public.require_cashier(o.business_id, p_outlet);
  -- Already paid by an earlier try: nothing more to do.
  select id into v_bill from public.bills where outlet_id = p_outlet and client_ref = p_client_ref;
  if v_bill is not null then return v_bill; end if;

  if p_voucher_code is not null and btrim(p_voucher_code) <> '' then
    select * into mv from public.member_vouchers where code = upper(btrim(p_voucher_code)) and business_id = o.business_id for update;
    if mv.id is null then raise exception 'Unknown voucher' using errcode = 'P0001', hint = 'voucherUnknown'; end if;
    if mv.used_at is not null then raise exception 'Voucher used' using errcode = 'P0001', hint = 'voucherUsed'; end if;
    if mv.expires_at < now() then raise exception 'Voucher expired' using errcode = 'P0001', hint = 'voucherExpired'; end if;
    if v_member is not null and v_member <> mv.member_id then
      raise exception 'Voucher belongs to another member' using errcode = 'P0001', hint = 'voucherOther';
    end if;
    v_member := mv.member_id;
    select * into vt from public.vouchers where id = mv.voucher_id;
    v_mv := mv.id; v_vname := vt.name; v_kind := vt.kind; v_value := vt.value; v_min := vt.min_spend;
  end if;
  if v_member is not null and not exists (select 1 from public.members where id = v_member and business_id = o.business_id) then
    raise exception 'Unknown member' using errcode = 'P0001', hint = 'memberUnknown';
  end if;

  v_bill := public.pay_bill_ref(p_client_ref, p_outlet, p_table_label, p_picks, p_split, p_method, null);
  select * into b from public.bills where id = v_bill;

  if v_mv is not null then
    if b.subtotal < v_min then
      raise exception 'Minimum spend not reached' using errcode = 'P0001', hint = 'minSpend';
    end if;
    v_disc := public.voucher_discount(b.subtotal, v_kind, v_value);
  end if;
  v_tot := public.calc_totals(b.subtotal - v_disc, b.service_bp, b.sst_bp, o.cash_rounding, o.currency, b.is_cash);
  if p_cash_received is not null and (not b.is_cash or p_cash_received < v_tot.total) then
    raise exception 'Cash received is less than the total' using errcode = 'P0001', hint = 'short';
  end if;

  select * into ls from public.loyalty_settings where business_id = o.business_id;
  if v_member is not null then
    if coalesce(ls.points_on, true) then
      v_points := floor(v_tot.total::numeric * coalesce(ls.points_per_unit, 1) / public.points_unit(o.currency))::integer;
    end if;
    if coalesce(ls.stamps_on, false) then v_stamps := 1; end if;
  end if;

  update public.bills set
    discount = v_disc,
    voucher_name = v_vname,
    service_charge = v_tot.service_charge, sst = v_tot.sst, rounding = v_tot.rounding, total = v_tot.total,
    cash_received = p_cash_received,
    member_id = v_member,
    member_voucher_id = v_mv,
    points_earned = v_points,
    stamps_earned = v_stamps
  where id = v_bill;

  if v_mv is not null then
    update public.member_vouchers set used_at = now(), used_bill_id = v_bill where id = v_mv;
  end if;
  if v_member is not null then
    update public.members set points = points + v_points, stamps = stamps + v_stamps, visits = visits + 1, last_visit_at = now()
    where id = v_member;
    insert into public.member_ledger (business_id, member_id, outlet_id, bill_id, points, stamps, reason, created_by)
    values (o.business_id, v_member, p_outlet, v_bill, v_points, v_stamps, 'earn', auth.uid());
    -- Full stamp card: swap the stamps for the stamp-card voucher.
    if v_stamps > 0 and (select stamps from public.members where id = v_member) >= ls.stamps_needed then
      select * into v_reward from public.vouchers where business_id = o.business_id and source = 'stamps' and active order by created_at limit 1;
      if v_reward.id is not null then
        update public.members set stamps = stamps - ls.stamps_needed where id = v_member;
        insert into public.member_ledger (business_id, member_id, outlet_id, bill_id, stamps, reason, note, created_by)
        values (o.business_id, v_member, p_outlet, v_bill, -ls.stamps_needed, 'stamp_reward', left(v_reward.name, 200), auth.uid());
        perform public.issue_voucher(v_member, v_reward.id, auth.uid());
      end if;
    end if;
  end if;
  return v_bill;
end $$;

-- New businesses in baht, rupiah or dong pay AOMI in USD.
create or replace function public.create_business(
  p_name text,
  p_outlet_name text,
  p_currency text default 'MYR',
  p_locale text default 'en',
  p_kind text default 'fnb'
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_business uuid;
  v_outlet uuid;
begin
  if v_uid is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;
  insert into public.businesses (name, kind, default_locale, billing_currency, created_by)
  values (btrim(p_name), p_kind, p_locale, case when p_currency = 'MYR' then 'MYR' else 'USD' end, v_uid)
  returning id into v_business;
  insert into public.business_members (business_id, user_id, role) values (v_business, v_uid, 'owner');
  insert into public.outlets (business_id, name, currency)
  values (v_business, btrim(coalesce(nullif(btrim(p_outlet_name), ''), p_name)), p_currency)
  returning id into v_outlet;
  if p_kind = 'fnb' then
    insert into public.dining_tables (business_id, outlet_id, label, sort)
    select v_business, v_outlet, n::text, n from generate_series(1, 5) as n;
  end if;
  return v_business;
end $$;

-- Change an outlet's currency: owner or manager, only before its first sale
-- (receipts keep their own currency, but reports add them up).
create or replace function public.set_outlet_currency(p_outlet uuid, p_currency text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_business uuid;
begin
  select business_id into v_business from public.outlets where id = p_outlet;
  if v_business is null or not public.has_business_role(v_business, '{owner,manager}') or not public.can_access_outlet(v_business, p_outlet) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if p_currency not in ('MYR', 'USD', 'THB', 'IDR', 'VND') then
    raise exception 'Unknown currency' using errcode = '22023';
  end if;
  if exists (select 1 from public.outlets where id = p_outlet and currency = p_currency) then
    return;
  end if;
  if exists (select 1 from public.bills where outlet_id = p_outlet) then
    raise exception 'currency_locked' using errcode = 'P0001';
  end if;
  update public.outlets set currency = p_currency where id = p_outlet;
end $$;
revoke execute on function public.set_outlet_currency(uuid, text) from public, anon;
grant execute on function public.set_outlet_currency(uuid, text) to authenticated;

-- ===== 20261230000041_member_pin_attempts.sql =====
-- Member PIN sign-in: count the attempt BEFORE the PIN is checked, in one
-- atomic UPDATE. Previously the server read pin_fails, checked the PIN and
-- wrote pin_fails + 1 back, so many sign-ins sent at the same moment all saw
-- the same count and the 5-try lockout could be skipped (PIN guessing).
--
-- Concurrent calls queue on the row lock and Postgres re-checks the WHERE
-- after the wait, so at most p_max attempts get through per lock window.
-- The 5th attempt sets the lock at once (a correct PIN then clears it).
-- Returns false when the member is locked: don't check the PIN at all.
create function public.member_pin_attempt(p_member uuid, p_max integer, p_lock_minutes integer) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  v_ok boolean;
begin
  update public.members set
    pin_fails = case when pin_fails + 1 >= p_max then 0 else pin_fails + 1 end,
    pin_locked_until = case when pin_fails + 1 >= p_max then now() + make_interval(mins => p_lock_minutes) else null end
  where id = p_member and (pin_locked_until is null or pin_locked_until <= now())
  returning true into v_ok;
  return coalesce(v_ok, false);
end $$;

revoke execute on function public.member_pin_attempt(uuid, integer, integer) from public, anon, authenticated;
grant execute on function public.member_pin_attempt(uuid, integer, integer) to service_role;

-- ===== 20261231000042_user_by_email.sql =====
-- Find a login's id by email in one indexed lookup. The server used to page
-- through every user (200 at a time, giving up after a few thousand), so
-- adding an existing person as staff would start failing as AOMI grows.
-- Supabase stores emails in lower case. Server only (service role).
create function public.auth_user_id_by_email(p_email text) returns uuid
language sql stable security definer set search_path = '' as $$
  select id from auth.users where email = lower(btrim(p_email)) limit 1
$$;

revoke execute on function public.auth_user_id_by_email(text) from public, anon, authenticated;
grant execute on function public.auth_user_id_by_email(text) to service_role;

-- ===== 20270101000043_manual_discount.sql =====
-- Manual discount at the till: % or amount off the subtotal (before service
-- charge and SST, like a voucher), with a reason and a manager PIN (café
-- screens run on the business login, so the till always asks for the PIN,
-- like voids; approve_action checks it). Recorded on the bill: who approved
-- it and why. The member payment function takes the discount as
-- optional extra arguments (old callers keep working); it now also runs for a
-- discount without any member or voucher.

alter table public.bills
  add column discount_reason text check (char_length(discount_reason) <= 120),
  add column discount_by uuid references auth.users (id);

drop function public.pay_bill_member(uuid, uuid, text, jsonb, boolean, text, integer, uuid, text);

create function public.pay_bill_member(
  p_client_ref uuid,
  p_outlet uuid,
  p_table_label text,
  p_picks jsonb,
  p_split boolean,
  p_method text,
  p_cash_received integer,
  p_member uuid,
  p_voucher_code text,
  p_disc_kind text default null,
  p_disc_value integer default null,
  p_disc_reason text default null,
  p_pin text default null
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_bill uuid;
  b record;
  o record;
  ls record;
  mv record;
  vt record;
  v_mv uuid;
  v_vname text;
  v_kind text;
  v_value integer;
  v_min integer := 0;
  v_member uuid := p_member;
  v_disc integer := 0;
  v_tot public.bill_totals;
  v_points integer := 0;
  v_stamps integer := 0;
  v_reward record;
  v_manual boolean := p_disc_kind is not null;
  v_approver uuid;
begin
  select * into o from public.outlets where id = p_outlet;
  if o.id is null then raise exception 'Unknown outlet' using errcode = 'P0001'; end if;
  perform public.require_cashier(o.business_id, p_outlet);
  -- Already paid by an earlier try: nothing more to do.
  select id into v_bill from public.bills where outlet_id = p_outlet and client_ref = p_client_ref;
  if v_bill is not null then return v_bill; end if;

  if p_voucher_code is not null and btrim(p_voucher_code) <> '' then
    select * into mv from public.member_vouchers where code = upper(btrim(p_voucher_code)) and business_id = o.business_id for update;
    if mv.id is null then raise exception 'Unknown voucher' using errcode = 'P0001', hint = 'voucherUnknown'; end if;
    if mv.used_at is not null then raise exception 'Voucher used' using errcode = 'P0001', hint = 'voucherUsed'; end if;
    if mv.expires_at < now() then raise exception 'Voucher expired' using errcode = 'P0001', hint = 'voucherExpired'; end if;
    if v_member is not null and v_member <> mv.member_id then
      raise exception 'Voucher belongs to another member' using errcode = 'P0001', hint = 'voucherOther';
    end if;
    v_member := mv.member_id;
    select * into vt from public.vouchers where id = mv.voucher_id;
    v_mv := mv.id; v_vname := vt.name; v_kind := vt.kind; v_value := vt.value; v_min := vt.min_spend;
  end if;
  if v_member is not null and not exists (select 1 from public.members where id = v_member and business_id = o.business_id) then
    raise exception 'Unknown member' using errcode = 'P0001', hint = 'memberUnknown';
  end if;

  -- Manual discount (% or amount off, with a reason), approved by a manager PIN.
  -- One discount per bill: a voucher or a manual discount.
  if v_manual then
    if p_disc_kind not in ('percent', 'amount') or p_disc_value is null or p_disc_value <= 0
       or (p_disc_kind = 'percent' and p_disc_value > 10000) then
      raise exception 'Bad discount' using errcode = 'P0001', hint = 'amount';
    end if;
    if char_length(btrim(coalesce(p_disc_reason, ''))) = 0 then
      raise exception 'A reason is needed' using errcode = 'P0001', hint = 'reason';
    end if;
    if v_mv is not null then
      raise exception 'Voucher and discount together' using errcode = 'P0001', hint = 'oneDiscount';
    end if;
    v_approver := public.approve_action(o.business_id, p_pin);
    -- Wrong PIN: return null (not raise) so the failed attempt is kept for the lockout.
    if v_approver is null then return null; end if;
  end if;

  v_bill := public.pay_bill_ref(p_client_ref, p_outlet, p_table_label, p_picks, p_split, p_method, null);
  select * into b from public.bills where id = v_bill;

  if v_mv is not null then
    if b.subtotal < v_min then
      raise exception 'Minimum spend not reached' using errcode = 'P0001', hint = 'minSpend';
    end if;
    v_disc := public.voucher_discount(b.subtotal, v_kind, v_value);
  end if;
  if v_manual then
    v_disc := public.voucher_discount(b.subtotal, p_disc_kind, p_disc_value);
  end if;
  v_tot := public.calc_totals(b.subtotal - v_disc, b.service_bp, b.sst_bp, o.cash_rounding, o.currency, b.is_cash);
  if p_cash_received is not null and (not b.is_cash or p_cash_received < v_tot.total) then
    raise exception 'Cash received is less than the total' using errcode = 'P0001', hint = 'short';
  end if;

  select * into ls from public.loyalty_settings where business_id = o.business_id;
  if v_member is not null then
    if coalesce(ls.points_on, true) then
      v_points := floor(v_tot.total::numeric * coalesce(ls.points_per_unit, 1) / 100)::integer;
    end if;
    if coalesce(ls.stamps_on, false) then v_stamps := 1; end if;
  end if;

  update public.bills set
    discount = v_disc,
    voucher_name = v_vname,
    discount_reason = case when v_manual then left(btrim(p_disc_reason), 120) end,
    discount_by = v_approver,
    service_charge = v_tot.service_charge, sst = v_tot.sst, rounding = v_tot.rounding, total = v_tot.total,
    cash_received = p_cash_received,
    member_id = v_member,
    member_voucher_id = v_mv,
    points_earned = v_points,
    stamps_earned = v_stamps
  where id = v_bill;

  if v_mv is not null then
    update public.member_vouchers set used_at = now(), used_bill_id = v_bill where id = v_mv;
  end if;
  if v_member is not null then
    update public.members set points = points + v_points, stamps = stamps + v_stamps, visits = visits + 1, last_visit_at = now()
    where id = v_member;
    insert into public.member_ledger (business_id, member_id, outlet_id, bill_id, points, stamps, reason, created_by)
    values (o.business_id, v_member, p_outlet, v_bill, v_points, v_stamps, 'earn', auth.uid());
    -- Full stamp card: swap the stamps for the stamp-card voucher.
    if v_stamps > 0 and (select stamps from public.members where id = v_member) >= ls.stamps_needed then
      select * into v_reward from public.vouchers where business_id = o.business_id and source = 'stamps' and active order by created_at limit 1;
      if v_reward.id is not null then
        update public.members set stamps = stamps - ls.stamps_needed where id = v_member;
        insert into public.member_ledger (business_id, member_id, outlet_id, bill_id, stamps, reason, note, created_by)
        values (o.business_id, v_member, p_outlet, v_bill, -ls.stamps_needed, 'stamp_reward', left(v_reward.name, 200), auth.uid());
        perform public.issue_voucher(v_member, v_reward.id, auth.uid());
      end if;
    end if;
  end if;
  return v_bill;
end $$;

revoke execute on function public.pay_bill_member(uuid, uuid, text, jsonb, boolean, text, integer, uuid, text, text, integer, text, text) from public, anon;
grant execute on function public.pay_bill_member(uuid, uuid, text, jsonb, boolean, text, integer, uuid, text, text, integer, text, text) to authenticated;

-- ===== 20270102000044_qr_confirm.sql =====
-- Staff confirm new QR orders (Settings → Features, off by default).
--
-- A table's QR link never changes, so someone who scanned it once (or has a
-- photo of it) could keep ordering from home. With this switched on, the FIRST
-- order from a phone at a table waits on the cashier screen; staff Accept it
-- (it goes to the kitchen as a normal QR order) or Reject it. While that phone
-- has unpaid items on the table, its next orders go straight to the kitchen.
-- After the bill is paid, the next order from that phone waits again.
--
-- Waiting orders live in their own table, so kitchen screens, bills and
-- reports only ever see accepted orders.

create table public.qr_pending (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  outlet_id uuid not null references public.outlets (id) on delete cascade,
  table_id uuid not null references public.dining_tables (id) on delete cascade,
  table_label text not null,
  customer_session uuid not null,
  lines jsonb not null,
  subtotal integer not null check (subtotal >= 0),
  created_at timestamptz not null default now(),
  decided_at timestamptz,
  decided_by uuid references auth.users (id),
  rejected boolean not null default false,
  order_id uuid references public.orders (id) on delete set null
);
create index qr_pending_waiting_idx on public.qr_pending (outlet_id, created_at) where decided_at is null;
create index qr_pending_session_idx on public.qr_pending (table_id, customer_session, created_at);

alter table public.qr_pending enable row level security;
revoke all on public.qr_pending from anon, authenticated;
grant select on public.qr_pending to authenticated;
-- Staff of the outlet see its waiting orders. All writes go through the functions below.
create policy qr_pending_staff_read on public.qr_pending for select to authenticated
  using (public.can_access_outlet(business_id, outlet_id));

-- Does this phone's order have to wait for staff? (Server, for the QR page.)
create function public.qr_order_needs_ok(p_outlet uuid, p_table uuid, p_session uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select features ->> 'confirmQr' = 'true' from public.outlets where id = p_outlet), false)
    and not exists (
      select 1 from public.orders o join public.order_lines l on l.order_id = o.id
      where o.outlet_id = p_outlet and o.table_id = p_table and o.customer_session = p_session
        and o.cancelled_at is null and l.bill_id is null
        and o.created_at > now() - interval '12 hours'
    )
$$;

-- Park a priced QR order for staff. Same spam guard as orders (10 per table
-- per 10 minutes, waiting and placed together) and at most 3 waiting per phone.
create function public.hold_qr_order(p_outlet uuid, p_table uuid, p_session uuid, p_lines jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_business uuid;
  v_label text;
  v_id uuid;
begin
  select business_id into v_business from public.outlets where id = p_outlet;
  select label into v_label from public.dining_tables where id = p_table and outlet_id = p_outlet;
  if v_business is null or v_label is null then raise exception 'Unknown table' using errcode = 'P0001'; end if;
  if p_session is null then raise exception 'Missing session' using errcode = 'P0001'; end if;
  if jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) not between 1 and 30 then
    raise exception 'Order must have 1 to 30 lines' using errcode = 'P0001', hint = 'lines';
  end if;
  if (select count(*) from public.qr_pending where table_id = p_table and created_at > now() - interval '10 minutes')
     + (select count(*) from public.orders where table_id = p_table and created_at > now() - interval '10 minutes') >= 10
     or (select count(*) from public.qr_pending where table_id = p_table and customer_session = p_session and decided_at is null) >= 3 then
    raise exception 'Too many orders' using errcode = 'P0001', hint = 'rate';
  end if;
  insert into public.qr_pending (business_id, outlet_id, table_id, table_label, customer_session, lines, subtotal)
  values (
    v_business, p_outlet, p_table, v_label, p_session, p_lines,
    (select coalesce(sum((l ->> 'unitPrice')::integer * (l ->> 'qty')::integer), 0) from jsonb_array_elements(p_lines) l)
  )
  returning id into v_id;
  return v_id;
end $$;

-- Staff accept: the order goes to the kitchen (checked against the menu again,
-- so a dish that sold out meanwhile is refused). Returns the order number.
create function public.accept_qr_order(p_pending uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare
  p record;
  v_order uuid;
  v_no text;
begin
  select * into p from public.qr_pending where id = p_pending for update;
  if p.id is null then raise exception 'Not found' using errcode = 'P0001', hint = 'state'; end if;
  perform public.require_cashier(p.business_id, p.outlet_id);
  if p.decided_at is not null then raise exception 'Already decided' using errcode = 'P0001', hint = 'state'; end if;
  select c.order_id, c.order_no into v_order, v_no
    from public.create_order(p.outlet_id, p.table_id, null, 'qr', null, p.customer_session, auth.uid(), p.lines) c;
  update public.qr_pending set decided_at = now(), decided_by = auth.uid(), order_id = v_order where id = p.id;
  return v_no;
end $$;

-- Staff reject: the customer's page shows it wasn't accepted.
create function public.reject_qr_order(p_pending uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  p record;
begin
  select * into p from public.qr_pending where id = p_pending for update;
  if p.id is null then raise exception 'Not found' using errcode = 'P0001', hint = 'state'; end if;
  perform public.require_cashier(p.business_id, p.outlet_id);
  if p.decided_at is not null then raise exception 'Already decided' using errcode = 'P0001', hint = 'state'; end if;
  update public.qr_pending set decided_at = now(), decided_by = auth.uid(), rejected = true where id = p.id;
end $$;

revoke execute on function public.qr_order_needs_ok(uuid, uuid, uuid) from public, anon, authenticated;
revoke execute on function public.hold_qr_order(uuid, uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.qr_order_needs_ok(uuid, uuid, uuid) to service_role;
grant execute on function public.hold_qr_order(uuid, uuid, uuid, jsonb) to service_role;
revoke execute on function public.accept_qr_order(uuid) from public, anon;
revoke execute on function public.reject_qr_order(uuid) from public, anon;
grant execute on function public.accept_qr_order(uuid) to authenticated;
grant execute on function public.reject_qr_order(uuid) to authenticated;
