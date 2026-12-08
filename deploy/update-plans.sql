-- AOMI update: Plans & prices in AOMI Admin + the Enforce plans switch (starts OFF = pilot mode).
-- Paste into Supabase → SQL Editor → New query → Run (once).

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
