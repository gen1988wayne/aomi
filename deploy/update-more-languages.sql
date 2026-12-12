-- AOMI update: Thai, Indonesian and Vietnamese + baht, rupiah and dong (safe to run again).
-- Paste into Supabase → SQL Editor → New query → Run.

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
