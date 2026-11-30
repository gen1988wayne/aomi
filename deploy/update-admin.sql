-- AOMI update: AOMI Admin console (plans, feature switches, suspend, notes, audit log).
-- Paste into Supabase → SQL Editor → New query → Run (once).
-- Then run make-me-admin.sql (sent separately) to make yourself the first super admin.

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
