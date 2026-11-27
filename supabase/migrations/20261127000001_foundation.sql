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
