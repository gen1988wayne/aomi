-- AOMI update: Shift close + Call waiter / Request bill + Split bill equally.
-- Paste into Supabase → SQL Editor → New query → Run (once).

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
