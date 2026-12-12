-- AOMI update: manual discount, staff-confirmed QR orders, member PIN lockout fix, faster staff lookup.
-- Paste into Supabase → SQL Editor → New query → Run (once).
--  * Manual discount at the till (% or amount off, reason, manager PIN).
--  * Optional "Staff confirm new QR orders" (Settings → Features; off until switched on).
--  * Member PIN sign-in: the 5-try lockout can no longer be skipped by sending many tries at once.
--  * Faster staff lookup by email (works past thousands of users).

-- ===== 20261229000040_member_pin_attempts.sql =====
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

-- ===== 20261230000041_user_by_email.sql =====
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

-- ===== 20261231000042_manual_discount.sql =====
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

-- ===== 20270101000043_qr_confirm.sql =====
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
