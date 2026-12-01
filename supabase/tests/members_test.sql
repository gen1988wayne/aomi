-- Members: join, points, stamps, vouchers (discount before service + SST), void, privacy.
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
update public.outlets set sst_bp = 600, service_charge_bp = 1000, cash_rounding = true where id = :'outlet';
select public.import_menu_items(:'outlet', '[{"name":"Platter","price":5000}]'::jsonb);
select id as platter from public.menu_items \gset
select id as t1 from public.dining_tables where label = '1' \gset
-- Loyalty: RM1 = 1 point, stamp card of 2
insert into public.loyalty_settings (business_id, points_on, points_per_unit, stamps_on, stamps_needed) values (:'biz', true, 1, true, 2);
insert into public.vouchers (business_id, name, kind, value, source, valid_days) values (:'biz', 'Welcome RM3', 'amount', 300, 'welcome', 30);
insert into public.vouchers (business_id, name, kind, value, source, points_cost) values (:'biz', 'RM5 off', 'amount', 500, 'points', 50);
insert into public.vouchers (business_id, name, kind, value, source) values (:'biz', 'Free drink', 'amount', 990, 'stamps');
insert into public.vouchers (business_id, name, kind, value, min_spend, source) values (:'biz', '10% off', 'percent', 1000, 4000, 'manual');
insert into public.vouchers (business_id, name, kind, value, source) values (:'biz', 'Birthday 20%', 'percent', 2000, 'birthday');
select id as v_points from public.vouchers where source = 'points' \gset
select id as v_manual from public.vouchers where source = 'manual' \gset
reset role;

-- Customers can't call member functions directly
set role anon;
\set ON_ERROR_STOP 0
select public.member_join(:'biz', :'outlet', '+60123456789', 'Ali', null, 'x', true);
\set ON_ERROR_STOP 1
reset role;

-- Server: Ali joins (gets the welcome voucher); the same phone can't join twice
select public.member_join(:'biz', :'outlet', '+60123456789', 'Ali', ((now() at time zone 'Asia/Kuala_Lumpur')::date - interval '30 years')::date, 'scrypt$hash', true) as ali \gset
\set ON_ERROR_STOP 0
select public.member_join(:'biz', :'outlet', '+60123456789', 'Ali 2', null, 'scrypt$hash', false);
\set ON_ERROR_STOP 1
select public.ensure_birthday_vouchers(:'ali') as bday1 \gset
select public.ensure_birthday_vouchers(:'ali') as bday2 \gset
do $$ begin
  assert (select count(*) from public.member_vouchers mv join public.vouchers v on v.id = mv.voucher_id where v.source = 'welcome') = 1, 'welcome voucher';
end $$;
select :'bday1'::int = 1 and :'bday2'::int = 0 as bday_ok \gset
\if :bday_ok
\else
  select 1/0; -- birthday voucher once a year
\endif

-- Order RM 100: 2 x Platter
select public.create_order(:'outlet', :'t1', null, 'qr', null, null, null, ('[{"itemId":"' || :'platter' || '","qty":2,"unitPrice":5000}]')::jsonb);

-- Staff: kitchen can't pay; other business can't see members; nobody sees PIN hashes
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000e');
\set ON_ERROR_STOP 0
select public.pay_bill_member(gen_random_uuid(), :'outlet', '1', null, false, 'card', null, :'ali', null);
\set ON_ERROR_STOP 1
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
do $$ begin assert (select count(*) from public.members) = 0, 'other business sees no members'; end $$;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
\set ON_ERROR_STOP 0
select pin_hash from public.members;
\set ON_ERROR_STOP 1
do $$ begin assert (select count(*) from public.members) = 1, 'cashier sees the member'; end $$;

-- Owner gives Ali the 10% voucher (min spend RM40); cashier can't give vouchers
\set ON_ERROR_STOP 0
select public.give_member_voucher(:'ali', :'v_manual');
\set ON_ERROR_STOP 1
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select public.give_member_voucher(:'ali', :'v_manual') as code10 \gset

-- Cashier: pay table 1 with the 10% voucher (member found from the voucher), cash RM 120
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
select public.pay_bill_member('11111111-1111-1111-1111-111111111111', :'outlet', '1', null, false, 'cash', 12000, null, :'code10') as bill1 \gset
-- Same request again (e.g. network retry): same bill, nothing doubled
select public.pay_bill_member('11111111-1111-1111-1111-111111111111', :'outlet', '1', null, false, 'cash', 12000, null, :'code10') as bill1b \gset
reset role;
-- Second order RM 50 on table 1
select public.create_order(:'outlet', :'t1', null, 'pos', null, null, null, ('[{"itemId":"' || :'platter' || '","qty":1,"unitPrice":5000}]')::jsonb);
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
-- The used voucher is refused, and nothing is paid
\set ON_ERROR_STOP 0
select public.pay_bill_member(gen_random_uuid(), :'outlet', '1', null, false, 'card', null, null, :'code10');
select public.pay_bill_member(gen_random_uuid(), :'outlet', '1', null, false, 'card', null, null, 'ZZZZZZZZ');
\set ON_ERROR_STOP 1
-- Pay by card as member Ali, no voucher: 50 + 5 + 3.30 = 58.30 → 58 points, 2nd stamp fills the card
select public.pay_bill_member(gen_random_uuid(), :'outlet', '1', null, false, 'card', null, :'ali', null) as bill2 \gset
reset role;

select (select total from public.bills where id = :'bill1') as t1,
       (select discount from public.bills where id = :'bill1') as d1,
       (select rounding from public.bills where id = :'bill1') as r1,
       (select points_earned from public.bills where id = :'bill1') as p1,
       (select points from public.members where id = :'ali') as pts,
       (select stamps from public.members where id = :'ali') as st,
       (select count(*) from public.member_vouchers mv join public.vouchers v on v.id = mv.voucher_id where v.source = 'stamps') as reward \gset
select :'bill1' = :'bill1b' and :'t1'::int = 10495 and :'d1'::int = 1000 and :'r1'::int = 1 and :'p1'::int = 104
   and :'pts'::int = 162 and :'st'::int = 0 and :'reward'::int = 1 as pay_ok \gset
\if :pay_ok
\else
  select 1/0; -- voucher discount, points or stamps wrong
\endif

-- Swap 50 points for RM5 off; not enough points is refused
select public.redeem_points(:'ali', :'v_points') as rm5code \gset
update public.vouchers set points_cost = 100000 where id = :'v_points';
\set ON_ERROR_STOP 0
select public.redeem_points(:'ali', :'v_points');
\set ON_ERROR_STOP 1

-- Void the voucher bill: its 104 points come back off, the voucher can be used again
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select public.void_bill(:'bill1', 'wrongMethod');
-- Owner adjusts points with a reason; no reason is refused
\set ON_ERROR_STOP 0
select public.adjust_member_points(:'ali', 5, '');
\set ON_ERROR_STOP 1
select public.adjust_member_points(:'ali', 5, 'Sorry for the wait');
reset role;
do $$ begin
  assert (select points from public.members where phone = '+60123456789') = 162 - 50 - 104 + 5, 'points after redeem, void and adjust';
  assert (select used_at is null from public.member_vouchers mv join public.vouchers v on v.id = mv.voucher_id where v.name = '10% off'), 'voucher usable again';
  assert (select count(*) from public.member_ledger) = 6, 'ledger: earn, earn, stamp_reward, redeem, void, adjust';
  assert (select visits from public.members where phone = '+60123456789') = 1, 'one visit left after void';
end $$;

-- PIN sign-in attempts: counted atomically before the PIN check; 5th attempt locks
set role anon;
do $$ begin
  perform public.member_pin_attempt('00000000-0000-0000-0000-000000000000', 5, 15);
  raise exception 'anon must not call member_pin_attempt';
exception when insufficient_privilege then null;
end $$;
reset role;
set role authenticated;
do $$ begin
  perform public.member_pin_attempt('00000000-0000-0000-0000-000000000000', 5, 15);
  raise exception 'authenticated must not call member_pin_attempt';
exception when insufficient_privilege then null;
end $$;
reset role;
update public.members set pin_fails = 0, pin_locked_until = null where id = :'ali';
do $$
declare
  m uuid := (select id from public.members where phone = '+60123456789');
  i integer;
begin
  for i in 1..4 loop
    assert public.member_pin_attempt(m, 5, 15), 'attempt ' || i || ' allowed';
  end loop;
  assert (select pin_fails from public.members where id = m) = 4, 'four attempts counted';
  assert public.member_pin_attempt(m, 5, 15), '5th attempt allowed (PIN still checked)';
  assert (select pin_locked_until > now() from public.members where id = m), '5th attempt locks';
  assert not public.member_pin_attempt(m, 5, 15), '6th attempt refused while locked';
  assert not public.member_pin_attempt(m, 5, 15), 'still refused';
  -- Lock expired: attempts allowed again, count restarts
  update public.members set pin_locked_until = now() - interval '1 second' where id = m;
  assert public.member_pin_attempt(m, 5, 15), 'allowed after lock ends';
  assert (select pin_fails = 1 and pin_locked_until is null from public.members where id = m), 'count restarts after lock';
end $$;
