-- Manager PIN approval for removals, cancellations and voids.
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'owner@test'),
  ('00000000-0000-0000-0000-00000000000b', 'other-owner@test'),
  ('00000000-0000-0000-0000-00000000000c', 'cashier@test'),
  ('00000000-0000-0000-0000-00000000000d', 'manager@test');
create or replace function pg_temp.as_user(p uuid) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', coalesce(p::text, ''), false); end $$;
grant execute on all functions in schema pg_temp to authenticated, anon, service_role;

set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select public.create_business('Leafy', 'Bangsar') as biz \gset
select id as outlet from public.outlets where business_id = :'biz' \gset
insert into public.business_members (business_id, user_id, role) values
  (:'biz', '00000000-0000-0000-0000-00000000000c', 'cashier'), (:'biz', '00000000-0000-0000-0000-00000000000d', 'manager');
select public.import_menu_items(:'outlet', '[{"name":"Latte","price":990}]'::jsonb);
select id as latte from public.menu_items \gset
select id as t1 from public.dining_tables where label = '1' \gset
-- another business with its own owner PIN
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
select public.create_business('Heiya', '') as other \gset
select public.set_my_pin(:'other', '1111');
reset role;

set role service_role;
select order_id as o1 from public.create_order(:'outlet', :'t1', null, 'qr', null, null, null, ('[{"itemId":"' || :'latte' || '","qty":3,"unitPrice":990}]')::jsonb) \gset
reset role;
select id as line from public.order_lines where order_id = :'o1' \gset

set role authenticated;
-- No manager PIN set yet → cashier is told to ask for one
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
\set ON_ERROR_STOP 0
select public.remove_order_line(:'line', 1, 'outOfStock', '', '1234');
-- Cashier cannot set a PIN; bad formats refused
select public.set_my_pin(:'biz', '1234');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select public.set_my_pin(:'biz', '12');
select public.set_my_pin(:'biz', '12a4');
\set ON_ERROR_STOP 1
select public.set_my_pin(:'biz', '2468');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000d');
select public.set_my_pin(:'biz', '135790');
select public.my_pin_status(:'biz') as status \gset

-- Cashier: no PIN → refused; another business's PIN → wrong; correct → done, approver recorded
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
\set ON_ERROR_STOP 0
select public.remove_order_line(:'line', 1, 'outOfStock');
\set ON_ERROR_STOP 1
select public.remove_order_line(:'line', 1, 'outOfStock', '', '1111') as r_other \gset
select coalesce(public.remove_order_line(:'line', 1, 'outOfStock', 'last one', '135790'), 'ok') as r_ok \gset
-- Cashier cannot read PIN hashes
\set ON_ERROR_STOP 0
select pin_hash from public.business_members;
\set ON_ERROR_STOP 1
reset role;
select (:'r_other' = 'pinWrong' and :'r_ok' = 'ok') as results_ok \gset
\if :results_ok
\else
  select 1/0; -- wrong PIN must return pinWrong; correct PIN must succeed
\endif
do $$ begin
  assert (select sum(qty) from public.order_lines) = 2, 'only the approved removal happened';
  assert (select approved_by from public.order_line_removals) = '00000000-0000-0000-0000-00000000000d', 'approved by the manager whose PIN was used';
  assert (select removed_by from public.order_line_removals) = '00000000-0000-0000-0000-00000000000c', 'done by the cashier';
  assert (select count(*) from public.pin_attempts where not ok) = 1, 'wrong attempt recorded';
  assert (select pin_hash !~ '2468' and pin_salt is not null from public.business_members where user_id = '00000000-0000-0000-0000-00000000000a' and pin_hash is not null), 'stored hashed';
end $$;
select (:'status'::jsonb ->> 'mine' = 'true' and :'status'::jsonb ->> 'anyManager' = 'true') as status_ok \gset
\if :status_ok
\else
  select 1/0; -- pin status
\endif

-- Lockout: 5 wrong tries in 10 minutes block even the right PIN
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
select public.cancel_order(:'o1', 'changedMind', '', '0000') from generate_series(1, 4);
\set ON_ERROR_STOP 0
select public.cancel_order(:'o1', 'changedMind', '', '2468');
\set ON_ERROR_STOP 1
reset role;
do $$ begin
  assert (select cancelled_at is null from public.orders), 'locked out: not cancelled even with the right PIN';
  assert (select count(*) from public.pin_attempts where not ok) = 5, '5 wrong attempts recorded';
end $$;

-- Shared till: with "always ask" on, even the owner's login needs a PIN
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
update public.outlets set pin_always = true where id = :'outlet';
select coalesce(public.cancel_order(:'o1', 'changedMind', '', '9999'), 'ok') as owner_wrong \gset
\set ON_ERROR_STOP 0
select public.cancel_order(:'o1', 'changedMind');
\set ON_ERROR_STOP 1
update public.outlets set pin_always = false where id = :'outlet';
reset role;
select (:'owner_wrong' = 'pinWrong') as owner_needs_pin \gset
\if :owner_needs_pin
\else
  select 1/0; -- owner should need the PIN when pin_always is on
\endif
do $$ begin assert (select cancelled_at is null from public.orders), 'not cancelled without PIN while pin_always'; end $$;

-- Owner acts without a PIN (pin_always off); approver is the owner
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select public.cancel_order(:'o1', 'changedMind');
reset role;
do $$ begin
  assert (select cancel_approved_by from public.orders) = '00000000-0000-0000-0000-00000000000a', 'owner approved own cancel';
end $$;

-- Old signatures are gone (no way around the PIN)
do $$ begin
  assert not exists (select 1 from pg_proc where proname = 'void_bill' and pronargs = 3), 'old void_bill removed';
  assert not exists (select 1 from pg_proc where proname = 'cancel_order' and pronargs = 3), 'old cancel_order removed';
  assert not exists (select 1 from pg_proc where proname = 'remove_order_line' and pronargs = 4), 'old remove_order_line removed';
end $$;
