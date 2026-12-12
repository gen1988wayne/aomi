-- Manual discount at the till: % or amount off the subtotal before service and SST,
-- reason required, manager PIN for cashiers (wrong PIN counted), one discount per bill.
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'owner@test'),
  ('00000000-0000-0000-0000-00000000000c', 'cashier@test');
create or replace function pg_temp.as_user(p uuid) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', coalesce(p::text, ''), false); end $$;
-- Runs a statement that must fail with this hint.
create or replace function pg_temp.expect_hint(p_sql text, p_hint text) returns void language plpgsql as $$
declare v_hint text;
begin
  execute p_sql;
  raise exception 'expected failure with hint %, but it succeeded: %', p_hint, p_sql;
exception when others then
  get stacked diagnostics v_hint = pg_exception_hint;
  if v_hint is distinct from p_hint then raise exception 'expected hint %, got % (%)', p_hint, v_hint, sqlerrm; end if;
end $$;
grant execute on all functions in schema pg_temp to authenticated, anon, service_role;

set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select public.create_business('Leafy', 'Bangsar') as biz \gset
select id as outlet from public.outlets where business_id = :'biz' \gset
insert into public.business_members (business_id, user_id, role) values (:'biz', '00000000-0000-0000-0000-00000000000c', 'cashier');
update public.outlets set sst_bp = 600, service_charge_bp = 1000, cash_rounding = true where id = :'outlet';
select public.import_menu_items(:'outlet', '[{"name":"Platter","price":5000}]'::jsonb);
select id as platter from public.menu_items \gset
select public.set_my_pin(:'biz', '2468');
reset role;
select id as t1 from public.dining_tables where outlet_id = :'outlet' and label = '1' \gset
select id as t2 from public.dining_tables where outlet_id = :'outlet' and label = '2' \gset
select id as t3 from public.dining_tables where outlet_id = :'outlet' and label = '3' \gset
select public.create_order(:'outlet', :'t1', null, 'pos', null, null, null, ('[{"itemId":"' || :'platter' || '","qty":1,"unitPrice":5000}]')::jsonb);
select public.create_order(:'outlet', :'t2', null, 'pos', null, null, null, ('[{"itemId":"' || :'platter' || '","qty":1,"unitPrice":5000}]')::jsonb);
select public.create_order(:'outlet', :'t3', null, 'pos', null, null, null, ('[{"itemId":"' || :'platter' || '","qty":1,"unitPrice":5000}]')::jsonb);
-- A member with a RM3 voucher, for the "one discount per bill" check
select public.member_join(:'biz', :'outlet', '+60123456789', 'Ali', null, 'scrypt$x$y', true) as ali \gset
insert into public.vouchers (business_id, name, kind, value, source) values (:'biz', 'RM3 off', 'amount', 300, 'manual');
select id as v3 from public.vouchers where name = 'RM3 off' \gset
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select public.give_member_voucher(:'ali', :'v3') as code3 \gset

-- Cashier: no PIN → refused; nothing paid
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
select pg_temp.expect_hint(format($q$select public.pay_bill_member(gen_random_uuid(), %L, '1', null, false, 'card', null, null, null, 'percent', 1000, 'Staff', null)$q$, :'outlet'), 'pinRequired');
-- Wrong PIN → null (attempt kept for the lockout); nothing paid
select public.pay_bill_member(gen_random_uuid(), :'outlet', '1', null, false, 'card', null, null, null, 'percent', 1000, 'Staff', '1111') is null as wrong_pin_null \gset
\if :wrong_pin_null
\else
  select 1/0; -- wrong PIN must return null
\endif
reset role;
do $$ begin
  assert (select count(*) from public.bills) = 0, 'nothing paid without a valid PIN';
  assert (select count(*) from public.pin_attempts where not ok) = 1, 'wrong PIN attempt recorded';
end $$;

-- Cashier with the manager PIN: 10% off RM50 by card → 45 + 4.50 service + 2.97 SST = 52.47
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
select public.pay_bill_member(gen_random_uuid(), :'outlet', '1', null, false, 'card', null, null, null, 'percent', 1000, '  Staff meal ', '2468') as bill1 \gset
-- Reason and value checks; voucher and discount together are refused
select pg_temp.expect_hint(format($q$select public.pay_bill_member(gen_random_uuid(), %L, '2', null, false, 'card', null, null, null, 'percent', 1000, '  ', '2468')$q$, :'outlet'), 'reason');
select pg_temp.expect_hint(format($q$select public.pay_bill_member(gen_random_uuid(), %L, '2', null, false, 'card', null, null, null, 'percent', 10001, 'x', '2468')$q$, :'outlet'), 'amount');
select pg_temp.expect_hint(format($q$select public.pay_bill_member(gen_random_uuid(), %L, '2', null, false, 'card', null, null, null, 'amount', 0, 'x', '2468')$q$, :'outlet'), 'amount');
select pg_temp.expect_hint(format($q$select public.pay_bill_member(gen_random_uuid(), %L, '2', null, false, 'card', null, null, null, 'bogus', 100, 'x', '2468')$q$, :'outlet'), 'amount');
select pg_temp.expect_hint(format($q$select public.pay_bill_member(gen_random_uuid(), %L, '2', null, false, 'card', null, null, %L, 'amount', 100, 'x', '2468')$q$, :'outlet', :'code3'), 'oneDiscount');

-- Owner (no PIN needed): RM 3.33 off table 2 in cash → 46.67 + 4.67 + 3.08 = 54.42 → rounds to 54.40
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select public.pay_bill_member(gen_random_uuid(), :'outlet', '2', null, false, 'cash', 6000, null, null, 'amount', 333, 'Regular', null) as bill2 \gset
-- An amount bigger than the bill is capped at the subtotal: total 0
select public.pay_bill_member(gen_random_uuid(), :'outlet', '3', null, false, 'card', null, null, null, 'amount', 99999, 'Complaint', null) as bill3 \gset
reset role;

do $$
declare b record;
begin
  select * into b from public.bills where id = (select id from public.bills where table_label = '1');
  assert b.discount = 500 and b.service_charge = 450 and b.sst = 297 and b.total = 5247, 'table 1 totals: ' || b.total;
  assert b.discount_reason = 'Staff meal' and b.voucher_name is null, 'reason trimmed, no voucher name';
  assert b.discount_by = '00000000-0000-0000-0000-00000000000a', 'approved by the owner (PIN owner)';
  select * into b from public.bills where table_label = '2';
  assert b.discount = 333 and b.service_charge = 467 and b.sst = 308 and b.rounding = -2 and b.total = 5440, 'table 2 totals: ' || b.total;
  assert b.discount_by = '00000000-0000-0000-0000-00000000000a', 'owner approves own discount';
  select * into b from public.bills where table_label = '3';
  assert b.discount = 5000 and b.total = 0, 'discount capped at subtotal';
  assert (select used_at is null from public.member_vouchers), 'voucher untouched by the refused payment';
end $$;
