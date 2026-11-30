-- Self pickup: members only, waits for the cashier, accept = kitchen order + paid bill + points.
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
select public.import_menu_items(:'outlet', '[{"name":"Platter","price":5000},{"name":"Gone","price":100}]'::jsonb);
select id as platter from public.menu_items where name = 'Platter' \gset
select id as gone from public.menu_items where name = 'Gone' \gset
update public.menu_items set sold_out = true where id = :'gone';
insert into public.loyalty_settings (business_id, points_on, points_per_unit, stamps_on, stamps_needed) values (:'biz', true, 1, false, 10);
reset role;

select public.member_join(:'biz', :'outlet', '+60123456789', 'Ali', null, 'scrypt$hash', false) as ali \gset
\set lines '[{"itemId":"' :platter '","qty":2,"unitPrice":5000}]'

-- Pickup is off until the owner switches it on with a payment QR
\set ON_ERROR_STOP 0
select * from public.place_pickup(:'outlet', :'ali', :'lines'::jsonb, 'asap', '');
\set ON_ERROR_STOP 1
do $$ begin assert (select count(*) from public.pickup_orders) = 0, 'off: nothing placed'; end $$;

-- Cashier can't change pickup settings; owner can
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
\set ON_ERROR_STOP 0
insert into public.pickup_settings (outlet_id, business_id, enabled, pay_qr_path) values (:'outlet', :'biz', true, 'x');
\set ON_ERROR_STOP 1
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
insert into public.pickup_settings (outlet_id, business_id, enabled, pay_qr_path) values (:'outlet', :'biz', true, :'biz' || '/' || :'outlet' || '/tng.png');
reset role;
do $$ begin assert (select count(*) from public.pickup_settings) = 1 and (select enabled from public.pickup_settings), 'owner saved settings'; end $$;

-- Customers can't call pickup functions directly
set role anon;
\set ON_ERROR_STOP 0
select * from public.place_pickup(:'outlet', :'ali', :'lines'::jsonb, 'asap', '');
\set ON_ERROR_STOP 1
reset role;

-- Server places Ali's pickup: RM 100 + 10% service + 6% SST = RM 116.60 (no cash rounding)
select pickup_id as p1, pickup_no as p1no, total as p1total from public.place_pickup(:'outlet', :'ali', :'lines'::jsonb, '15', 'Less ice') \gset
select :'p1no' = 'P001' and :'p1total'::int = 11660 as placed_ok \gset
\if :placed_ok
\else
  select 1/0; -- pickup number and total
\endif
-- Sold-out items are refused
\set ON_ERROR_STOP 0
select * from public.place_pickup(:'outlet', :'ali', ('[{"itemId":"' || :'gone' || '","qty":1,"unitPrice":100}]')::jsonb, 'asap', '');
\set ON_ERROR_STOP 1

-- Not in the kitchen or on any bill yet
do $$ begin
  assert (select count(*) from public.orders) = 0, 'no order before accept';
  assert (select name from public.pickup_orders, jsonb_to_recordset(lines) as l(name text)) = 'Platter', 'line names kept';
end $$;

-- Receipt upload: path must be inside the outlet folder
\set ON_ERROR_STOP 0
select public.attach_pickup_receipt(:'p1', :'ali', 'elsewhere/x.jpg');
\set ON_ERROR_STOP 1
select public.attach_pickup_receipt(:'p1', :'ali', :'biz' || '/' || :'outlet' || '/r1.jpg');
do $$ begin assert (select status from public.pickup_orders) = 'checking', 'checking after upload'; end $$;

-- Staff: kitchen can't accept; other business sees nothing; cashier sees it
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000e');
\set ON_ERROR_STOP 0
select public.accept_pickup(:'p1', 'tng');
\set ON_ERROR_STOP 1
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
do $$ begin assert (select count(*) from public.pickup_orders) = 0, 'other business sees no pickups'; end $$;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
do $$ begin assert (select count(*) from public.pickup_orders) = 1, 'cashier sees the pickup'; end $$;
-- Cash can't be used for a pickup paid by e-wallet
\set ON_ERROR_STOP 0
select public.accept_pickup(:'p1', 'cash');
\set ON_ERROR_STOP 1
select public.accept_pickup(:'p1', 'tng') as bill1 \gset
-- Accepting twice returns the same bill
select public.accept_pickup(:'p1', 'tng') = :'bill1' as same_bill \gset
\if :same_bill
\else
  select 1/0;
\endif
reset role;

do $$ begin
  assert (select status from public.pickup_orders) = 'accepted', 'accepted';
  assert (select count(*) from public.orders where table_label = 'Pickup P001' and customer_name = 'Ali' and status = 'new') = 1, 'kitchen order';
  assert (select total from public.bills) = 11660, 'bill total = what the customer paid';
  assert (select method_id from public.bills) = 'tng', 'paid by TNG';
  assert (select count(*) from public.order_lines where bill_id is null) = 0, 'nothing left open';
  assert (select points from public.members) = 116, 'points earned';
end $$;

-- Second pickup: reject needs a reason; the member can't cancel after it is decided
select pickup_id as p2 from public.place_pickup(:'outlet', :'ali', :'lines'::jsonb, 'asap', '') \gset
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
\set ON_ERROR_STOP 0
select public.reject_pickup(:'p2', ' ');
\set ON_ERROR_STOP 1
select public.reject_pickup(:'p2', 'No payment received');
reset role;
\set ON_ERROR_STOP 0
select public.cancel_pickup(:'p2', :'ali');
\set ON_ERROR_STOP 1
do $$ begin assert (select status || ':' || reject_reason from public.pickup_orders where pickup_no = 'P002') = 'rejected:No payment received', 'rejected'; end $$;

-- Member may cancel while waiting; at most 3 open pickups at once
select pickup_id as p3 from public.place_pickup(:'outlet', :'ali', :'lines'::jsonb, 'asap', '') \gset
select public.cancel_pickup(:'p3', :'ali');
select pickup_id from public.place_pickup(:'outlet', :'ali', :'lines'::jsonb, 'asap', '');
select pickup_id from public.place_pickup(:'outlet', :'ali', :'lines'::jsonb, 'asap', '');
select pickup_id from public.place_pickup(:'outlet', :'ali', :'lines'::jsonb, 'asap', '');
\set ON_ERROR_STOP 0
select pickup_id from public.place_pickup(:'outlet', :'ali', :'lines'::jsonb, 'asap', '');
\set ON_ERROR_STOP 1
do $$ begin
  assert (select status from public.pickup_orders where pickup_no = 'P003') = 'cancelled', 'cancelled';
  assert (select count(*) from public.pickup_orders where status = 'waiting') = 3, 'max 3 open';
end $$;
