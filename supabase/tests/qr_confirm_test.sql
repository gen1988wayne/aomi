-- Staff confirm new QR orders: off by default; a phone's first order waits; accept / reject;
-- trusted while that phone has unpaid items; staff of other businesses see nothing.
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'owner@test'),
  ('00000000-0000-0000-0000-00000000000b', 'other@test'),
  ('00000000-0000-0000-0000-00000000000c', 'cashier@test'),
  ('00000000-0000-0000-0000-00000000000e', 'kitchen@test');
create or replace function pg_temp.as_user(p uuid) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', coalesce(p::text, ''), false); end $$;
create or replace function pg_temp.expect_hint(p_sql text, p_hint text) returns void language plpgsql as $$
declare v_hint text;
begin
  execute p_sql;
  raise exception 'expected failure with hint %, but it succeeded: %', p_hint, p_sql;
exception when others then
  get stacked diagnostics v_hint = pg_exception_hint;
  if v_hint is distinct from p_hint then raise exception 'expected hint %, got % (%)', p_hint, v_hint, sqlerrm; end if;
end $$;
create or replace function pg_temp.expect_denied(p_sql text) returns void language plpgsql as $$
begin
  execute p_sql;
  raise exception 'expected permission denied: %', p_sql;
exception when insufficient_privilege then null;
end $$;
grant execute on all functions in schema pg_temp to authenticated, anon, service_role;

set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select public.create_business('Leafy', 'Bangsar') as biz \gset
select id as outlet from public.outlets where business_id = :'biz' \gset
insert into public.business_members (business_id, user_id, role) values
  (:'biz', '00000000-0000-0000-0000-00000000000c', 'cashier'), (:'biz', '00000000-0000-0000-0000-00000000000e', 'kitchen');
select public.import_menu_items(:'outlet', '[{"name":"Latte","price":990},{"name":"Toast","price":450}]'::jsonb);
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
select public.create_business('Other', 'KL') as biz2 \gset
reset role;
select id as latte from public.menu_items where name = 'Latte' \gset
select id as toast from public.menu_items where name = 'Toast' \gset
select id as t1 from public.dining_tables where outlet_id = :'outlet' and label = '1' \gset
\set phone_a '''aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'''
\set phone_b '''bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'''
\set lines '''[{"itemId":"LATTE","qty":2,"unitPrice":990,"options":[],"note":""},{"itemId":"TOAST","qty":1,"unitPrice":450,"options":[],"note":""}]'''
select replace(replace(:lines, 'LATTE', :'latte'), 'TOAST', :'toast') as lines_json \gset

-- Only the server may check or hold
set role anon;
select pg_temp.expect_denied(format('select public.hold_qr_order(%L, %L, %L, %L)', :'outlet', :'t1', :phone_a, :'lines_json'));
reset role;
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select pg_temp.expect_denied(format('select public.qr_order_needs_ok(%L, %L, %L)', :'outlet', :'t1', :phone_a));
select pg_temp.expect_denied(format('select public.hold_qr_order(%L, %L, %L, %L)', :'outlet', :'t1', :phone_a, :'lines_json'));
reset role;

-- Off by default: orders go straight through
do $$ begin
  assert not public.qr_order_needs_ok((select id from public.outlets limit 1), (select id from public.dining_tables where label = '1' limit 1), 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'), 'off by default';
end $$;
update public.outlets set features = features || '{"confirmQr": true}' where id = :'outlet';
select public.qr_order_needs_ok(:'outlet', :'t1', :phone_a) as needs_a \gset
\if :needs_a
\else
  select 1/0; -- switched on: a new phone must wait
\endif

-- Phone A orders: it waits (subtotal from the lines)
select public.hold_qr_order(:'outlet', :'t1', :phone_a, :'lines_json') as pend_a \gset
select public.hold_qr_order(:'outlet', :'t1', :phone_b, :'lines_json') as pend_b \gset
do $$ begin
  assert (select subtotal from public.qr_pending where customer_session = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa') = 2430, 'subtotal 2 x 9.90 + 4.50';
  assert (select count(*) from public.orders) = 0, 'nothing reaches the kitchen yet';
end $$;

-- Who can see and decide
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
do $$ begin assert (select count(*) from public.qr_pending) = 0, 'other business sees no waiting orders'; end $$;
select pg_temp.expect_denied(format('select public.accept_qr_order(%L)', :'pend_a'));
select pg_temp.as_user('00000000-0000-0000-0000-00000000000e');
select pg_temp.expect_denied(format('select public.accept_qr_order(%L)', :'pend_a'));
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
do $$ begin assert (select count(*) from public.qr_pending) = 2, 'cashier sees both'; end $$;
-- No direct writes
select pg_temp.expect_denied(format('update public.qr_pending set rejected = true where id = %L', :'pend_a'));

-- Cashier accepts A (goes to the kitchen as a QR order by this phone) and rejects B
select public.accept_qr_order(:'pend_a') as order_no \gset
select public.reject_qr_order(:'pend_b');
select pg_temp.expect_hint(format('select public.accept_qr_order(%L)', :'pend_b'), 'state');
select pg_temp.expect_hint(format('select public.reject_qr_order(%L)', :'pend_a'), 'state');
reset role;
do $$
declare o record;
begin
  select * into o from public.orders;
  assert o.source = 'qr' and o.customer_session = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa' and o.subtotal = 2430, 'accepted order placed';
  assert o.created_by = '00000000-0000-0000-0000-00000000000c', 'accepted by the cashier';
  assert (select count(*) from public.order_lines where order_id = o.id) = 2, 'both lines';
  assert (select order_id = o.id and decided_by = '00000000-0000-0000-0000-00000000000c' from public.qr_pending where customer_session = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'), 'pending links to the order';
  assert (select rejected from public.qr_pending where customer_session = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'), 'B rejected';
  assert (select count(*) from public.orders) = 1, 'rejected order never reached the kitchen';
end $$;

-- Phone A is now trusted at this table; phone B still waits
select not public.qr_order_needs_ok(:'outlet', :'t1', :phone_a) and public.qr_order_needs_ok(:'outlet', :'t1', :phone_b) as trust_ok \gset
\if :trust_ok
\else
  select 1/0; -- accepted phone should be trusted, other phone not
\endif

-- After the bill is paid, phone A waits again
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
select public.pay_bill_ref(gen_random_uuid(), :'outlet', '1', null, false, 'cash', null);
reset role;
select public.qr_order_needs_ok(:'outlet', :'t1', :phone_a) as waits_again \gset
\if :waits_again
\else
  select 1/0; -- paid bill should end the trust
\endif

-- Spam guard: at most 3 waiting per phone
select public.hold_qr_order(:'outlet', :'t1', 'cccccccc-cccc-cccc-cccc-cccccccccccc', :'lines_json');
select public.hold_qr_order(:'outlet', :'t1', 'cccccccc-cccc-cccc-cccc-cccccccccccc', :'lines_json');
select public.hold_qr_order(:'outlet', :'t1', 'cccccccc-cccc-cccc-cccc-cccccccccccc', :'lines_json');
select pg_temp.expect_hint(format('select public.hold_qr_order(%L, %L, %L, %L)', :'outlet', :'t1', 'cccccccc-cccc-cccc-cccc-cccccccccccc', :'lines_json'), 'rate');
