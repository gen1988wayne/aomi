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
