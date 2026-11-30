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
