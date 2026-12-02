-- Kiosks: owner/manager manage them; kiosk orders get K numbers and their own bill label.
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'owner@test'),
  ('00000000-0000-0000-0000-00000000000b', 'cashier@test'),
  ('00000000-0000-0000-0000-00000000000d', 'stranger@test');
create or replace function pg_temp.as_user(p uuid) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', coalesce(p::text, ''), false); end $$;
create or replace function pg_temp.ok(c boolean, m text) returns void language plpgsql as $$
begin if not coalesce(c, false) then raise exception 'assert failed: %', m; end if; end $$;
grant execute on all functions in schema pg_temp to authenticated, anon;

set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select public.create_business('Heiya', 'Puchong') as biz \gset
select id as outlet from public.outlets limit 1 \gset
insert into public.business_members (business_id, user_id, role) values (:'biz', '00000000-0000-0000-0000-00000000000b', 'cashier');
insert into public.kiosks (business_id, outlet_id, name) values (:'biz', :'outlet', 'Front kiosk');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
\set ON_ERROR_STOP 0
insert into public.kiosks (business_id, outlet_id, name) values (:'biz', :'outlet', 'Cashier kiosk');
\set ON_ERROR_STOP 1
select pg_temp.ok((select count(*) from public.kiosks) = 1, 'cashier sees the kiosk but cannot add one');
select pg_temp.ok((select count(*) from public.kiosks where token is not null) = 1, 'kiosk has a link token');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000d');
select pg_temp.ok((select count(*) from public.kiosks) = 0, 'stranger sees no kiosks');
reset role;
insert into public.menu_categories (business_id, outlet_id, name) values (:'biz', :'outlet', 'Coffee');
insert into public.menu_items (business_id, outlet_id, category_id, name, price) select :'biz', :'outlet', id, 'Latte', 990 from public.menu_categories where name = 'Coffee';
select id as item from public.menu_items where name = 'Latte' \gset
-- Server creates kiosk orders
select order_no as k1 from public.create_order(:'outlet', null, null, 'kiosk', 'Ali (Takeaway)', gen_random_uuid(), null, jsonb_build_array(jsonb_build_object('itemId', :'item', 'qty', 2, 'unitPrice', 990, 'options', '[]'::jsonb))) \gset
select order_no as k2 from public.create_order(:'outlet', null, null, 'kiosk', null, gen_random_uuid(), null, jsonb_build_array(jsonb_build_object('itemId', :'item', 'qty', 1, 'unitPrice', 990, 'options', '[]'::jsonb))) \gset
select pg_temp.ok(:'k1' like 'K%' and :'k2' like 'K%', 'kiosk orders get K numbers');
select pg_temp.ok((select table_label from public.orders where order_no = :'k1') = :'k1' || ' · Ali (Takeaway)', 'bill label = number + name');
select pg_temp.ok((select table_label from public.orders where order_no = :'k2') = :'k2', 'no name: bill label = number');
select pg_temp.ok((select table_id is null and source = 'kiosk' and subtotal = 1980 from public.orders where order_no = :'k1'), 'counter order, source kiosk, subtotal');
-- Other sources unchanged
select order_no as c1 from public.create_order(:'outlet', null, 'Takeaway 1', 'pos', null, null, null, jsonb_build_array(jsonb_build_object('itemId', :'item', 'qty', 1, 'unitPrice', 990, 'options', '[]'::jsonb))) \gset
select pg_temp.ok(:'c1' like 'C%', 'cashier orders still C numbers');
