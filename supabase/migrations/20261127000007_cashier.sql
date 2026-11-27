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
