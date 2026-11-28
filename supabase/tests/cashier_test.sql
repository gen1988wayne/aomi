-- Cashier money and integrity. Examples match src/modules/money/money.test.ts.
-- calc_totals parity with money.ts
do $$
declare r public.bill_totals;
begin
  r := public.calc_totals(2340, 1000, 600, true, 'MYR', false);
  assert (r.subtotal, r.service_charge, r.sst, r.rounding, r.total) = (2340, 234, 154, 0, 2728), 'card example';
  r := public.calc_totals(2340, 1000, 600, true, 'MYR', true);
  assert (r.service_charge, r.sst, r.rounding, r.total) = (234, 154, 2, 2730), 'cash example rounds up';
  r := public.calc_totals(10000, 1000, 600, true, 'MYR', false);
  assert (r.service_charge, r.sst, r.total) = (1000, 660, 11660), 'SST on service charge';
  r := public.calc_totals(1232, 0, 0, true, 'MYR', true);
  assert (r.rounding, r.total) = (-2, 1230), 'rounds down';
  r := public.calc_totals(1233, 0, 0, false, 'MYR', true);
  assert r.total = 1233, 'rounding off';
  r := public.calc_totals(1233, 0, 0, true, 'USD', true);
  assert r.total = 1233, 'USD no rounding';
  r := public.calc_totals(1290, 1000, 600, true, 'MYR', true);
  assert (r.service_charge, r.sst, r.rounding, r.total) = (129, 85, 1, 1505), 'split example';
  for i in 0..3000 by 7 loop
    r := public.calc_totals(i, 1000, 600, true, 'MYR', true);
    assert r.total = r.subtotal + r.service_charge + r.sst + r.rounding and r.total % 5 = 0 and abs(r.rounding) <= 2, 'invariants ' || i;
  end loop;
  assert public.round_cash(1001, 5) = 1000 and public.round_cash(1003, 5) = 1005 and public.round_cash(1006, 5) = 1005 and public.round_cash(1008, 5) = 1010, 'BNM rounding';
end $$;

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'owner@test'),
  ('00000000-0000-0000-0000-00000000000b', 'other@test'),
  ('00000000-0000-0000-0000-00000000000c', 'cashier@test'),
  ('00000000-0000-0000-0000-00000000000e', 'kitchen@test');
create or replace function pg_temp.as_user(p uuid) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', coalesce(p::text, ''), false); end $$;
grant execute on all functions in schema pg_temp to authenticated, anon, service_role;

set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select public.create_business('Leafy', 'Bangsar') as biz \gset
select id as outlet from public.outlets where business_id = :'biz' \gset
insert into public.business_members (business_id, user_id, role) values
  (:'biz', '00000000-0000-0000-0000-00000000000c', 'cashier'), (:'biz', '00000000-0000-0000-0000-00000000000e', 'kitchen');
update public.outlets set sst_bp = 600, service_charge_bp = 1000 where id = :'outlet';
select public.set_my_pin(:'biz', '2468');
select public.import_menu_items(:'outlet', '[{"name":"Latte","price":990},{"name":"Toast","price":650},{"name":"Nasi","price":1290}]'::jsonb);
select id as latte from public.menu_items where name = 'Latte' \gset
select id as toast from public.menu_items where name = 'Toast' \gset
select id as nasi from public.menu_items where name = 'Nasi' \gset
select id as t1 from public.dining_tables where label = '1' \gset
select id as t2 from public.dining_tables where label = '2' \gset
reset role;

-- Table 1: order A (2 latte, 1 toast), order B (3 nasi). Table 2: order C (1 toast).
set role service_role;
select order_id as oa from public.create_order(:'outlet', :'t1', null, 'qr', null, null, null,
  ('[{"itemId":"' || :'latte' || '","qty":2,"unitPrice":990},{"itemId":"' || :'toast' || '","qty":1,"unitPrice":650}]')::jsonb) \gset
select order_id as ob from public.create_order(:'outlet', :'t1', null, 'qr', null, null, null,
  ('[{"itemId":"' || :'nasi' || '","qty":3,"unitPrice":1290}]')::jsonb) \gset
select order_id as oc from public.create_order(:'outlet', :'t2', null, 'qr', null, null, null,
  ('[{"itemId":"' || :'toast' || '","qty":1,"unitPrice":650}]')::jsonb) \gset
reset role;
select id as nasi_line from public.order_lines where order_id = :'ob' \gset
select id as latte_line from public.order_lines where order_id = :'oa' and name = 'Latte' \gset

-- Kitchen staff and other businesses cannot pay, cancel, move or void
set role authenticated;
\set ON_ERROR_STOP 0
select pg_temp.as_user('00000000-0000-0000-0000-00000000000e');
select public.pay_bill(:'outlet', '1', null, 'cash');
select public.cancel_order(:'oa', 'other');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
select public.pay_bill(:'outlet', '1', null, 'cash');
select public.remove_order_line(:'nasi_line', 1, 'other');
select public.move_table(:'outlet', '1', :'t2');
\set ON_ERROR_STOP 1
reset role;
do $$ begin assert (select count(*) from public.bills) = 0, 'no bills from unauthorised users'; end $$;

-- Cashier: split — customer pays 1 latte + 2 nasi by card
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
select public.pay_bill(:'outlet', '1', ('[{"lineId":"' || :'latte_line' || '","qty":1},{"lineId":"' || :'nasi_line' || '","qty":2}]')::jsonb, 'card') as split_bill \gset
reset role;
do $$
declare b record;
begin
  select * into b from public.bills;
  -- subtotal 9.90 + 25.80 = 35.70; service 3.57; SST 6% of 39.27 = 2.3562 → 2.36; total 41.63 (card: no rounding)
  assert (b.subtotal, b.service_charge, b.sst, b.rounding, b.total) = (3570, 357, 236, 0, 4163), 'split totals ' || b.total;
  assert b.split and b.method_id = 'card' and not b.is_cash, 'split flags';
  assert b.receipt_no ~ '^\d{6}-001$', 'receipt no ' || b.receipt_no;
  assert b.order_nos = array['Q001', 'Q002'], 'order nos';
  assert jsonb_array_length(b.items) = 2, 'two receipt lines';
  assert (select sum(qty) from public.order_lines where bill_id is null and order_id in (select id from public.orders where table_label = '1')) = 3, 'remaining: 1 latte, 1 toast, 1 nasi';
  assert (select sum(qty) from public.order_lines where order_id in (select id from public.orders where table_label = '1')) = 6, 'no units lost';
end $$;

-- Remove 1 toast from order A with a reason; reason required
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
select id as toast_line from public.order_lines where order_id = :'oa' and name = 'Toast' \gset
\set ON_ERROR_STOP 0
select public.remove_order_line(:'toast_line', 1, '  ', '', '2468');
select public.remove_order_line(:'latte_line', 5, 'wrong', '', '2468');
-- order B is partly paid → cannot cancel
select public.cancel_order(:'ob', 'changedMind', '', '2468');
\set ON_ERROR_STOP 1
select public.remove_order_line(:'toast_line', 1, 'outOfStock', 'ran out', '2468');
reset role;
do $$ begin
  assert (select count(*) from public.order_line_removals where reason = 'outOfStock' and note = 'ran out' and qty = 1) = 1, 'removal logged';
  assert (select subtotal from public.orders where order_no = 'Q001') = 1980, 'order A subtotal now 2 latte';
  assert (select cancelled_at from public.orders where order_no = 'Q002') is null, 'partly paid order not cancelled';
end $$;

-- Move table 2 onto table 1 (busy) → bills merge
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
select public.move_table(:'outlet', '2', :'t1');
reset role;
do $$ begin
  assert (select count(*) from public.orders where table_label = '2') = 0, 'table 2 empty';
  assert (select sum(l.qty) from public.order_lines l join public.orders o on o.id = l.order_id where o.table_label = '1' and l.bill_id is null) = 3, 'merged open lines: latte, nasi, toast';
end $$;

-- Pay the rest in cash: short cash rejected, enough cash accepted, rounding applied
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
\set ON_ERROR_STOP 0
select public.pay_bill(:'outlet', '1', null, 'cash', 1000);
select public.pay_bill(:'outlet', '1', null, 'nope');
\set ON_ERROR_STOP 1
select public.pay_bill(:'outlet', '1', null, 'cash', 5000) as full_bill \gset
\set ON_ERROR_STOP 0
select public.pay_bill(:'outlet', '1', null, 'cash');
\set ON_ERROR_STOP 1
reset role;
do $$
declare b record;
begin
  select * into b from public.bills where not split;
  -- 9.90 + 12.90 + 6.50 = 29.30; service 2.93; SST 6% of 32.23 = 1.9338 → 1.93; 34.16 → cash 34.15
  assert (b.subtotal, b.service_charge, b.sst, b.rounding, b.total, b.cash_received) = (2930, 293, 193, -1, 3415, 5000), 'full cash bill ' || b.total;
  assert b.receipt_no ~ '-002$', 'second receipt';
  assert (select count(*) from public.order_lines where bill_id is null) = 0, 'everything paid';
end $$;

-- Void the split receipt → its lines go back and re-join? (their twins are paid, so they stay separate but unpaid)
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
\set ON_ERROR_STOP 0
select public.void_bill(:'split_bill', '', '', '2468');
\set ON_ERROR_STOP 1
select public.void_bill(:'split_bill', 'wrongMethod', 'customer paid cash', '2468');
\set ON_ERROR_STOP 0
select public.void_bill(:'split_bill', 'again', '', '2468');
\set ON_ERROR_STOP 1
reset role;
do $$ begin
  assert (select voided_at is not null and void_reason = 'wrongMethod' from public.bills where split), 'split voided';
  assert (select sum(qty) from public.order_lines where bill_id is null) = 3, 'split items back on the table: 1 latte + 2 nasi';
end $$;

-- Void the full bill too → all lines unpaid, twins re-joined into single lines
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
select public.void_bill(:'full_bill', 'mistake', '', '2468');
reset role;
do $$ begin
  assert (select count(*) from public.order_lines where bill_id is not null) = 0, 'all unpaid';
  assert (select qty from public.order_lines where name = 'Latte') = 2, 'latte lines re-joined into one line of 2';
  assert (select qty from public.order_lines where name = 'Nasi') = 3, 'nasi lines re-joined into one line of 3';
  assert (select count(*) from public.order_lines) = 3, 'latte (A), nasi (B), toast (C): nothing duplicated';
  assert (select count(*) from public.bills where voided_at is null) = 0, 'both receipts voided, numbers kept';
end $$;

-- Pay again after voids → new receipt number 003
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
select public.pay_bill(:'outlet', '1', null, 'tng');
reset role;
do $$ begin
  -- 2 x 9.90 + 3 x 12.90 + 6.50 = 65.00; service 6.50; SST 6% of 71.50 = 4.29; TNG: no rounding → 75.79
  assert (select receipt_no ~ '-003$' and total = 7579 from public.bills where voided_at is null), 'repay total';
end $$;

-- Payment methods: owner adds ShopeePay and turns card off; cash must stay; cashier cannot edit
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select public.set_payment_methods(:'outlet', '[{"id":"cash","on":true,"cash":true},{"id":"card","on":false},{"id":"c-shopeepay","name":"ShopeePay","on":true,"custom":true}]'::jsonb);
\set ON_ERROR_STOP 0
select public.set_payment_methods(:'outlet', '[{"id":"card","on":true}]'::jsonb);
select public.set_payment_methods(:'outlet', '[{"id":"cash","on":true},{"id":"cash","on":false}]'::jsonb);
select public.set_payment_methods(:'outlet', '[{"id":"cash","on":true},{"id":"x","on":true,"name":"0123456789012345678901234567890"}]'::jsonb);
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
select public.set_payment_methods(:'outlet', '[{"id":"cash","on":true}]'::jsonb);
\set ON_ERROR_STOP 1
select public.void_bill(id, 'test', '', '2468') from public.bills where voided_at is null;
\set ON_ERROR_STOP 0
select public.pay_bill(:'outlet', '1', null, 'card');
\set ON_ERROR_STOP 1
select public.pay_bill(:'outlet', '1', null, 'c-shopeepay');
reset role;
do $$ begin
  assert (select jsonb_array_length(payment_methods) from public.outlets) = 3, 'methods saved; invalid lists and cashier edits rejected';
  assert (select method_id || '|' || method_name from public.bills where voided_at is null) = 'c-shopeepay|ShopeePay', 'paid by custom method; disabled card refused';
end $$;
