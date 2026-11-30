-- AOMI update: Members, points, stamp card, vouchers + the daily demo cafe.
-- Paste into Supabase → SQL Editor → New query → Run (once).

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
