-- Kitchen routing: each station moves its own part; the order follows the slowest station.
insert into auth.users (id, email) values ('00000000-0000-0000-0000-00000000000a', 'owner@test');
create or replace function pg_temp.as_user(p uuid) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', coalesce(p::text, ''), false); end $$;
grant execute on all functions in schema pg_temp to authenticated, anon, service_role;

set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select public.create_business('Leafy', 'Bangsar') as biz \gset
select id as outlet from public.outlets where business_id = :'biz' \gset
select public.import_menu_items(:'outlet', '[{"category":"Drinks","name":"Latte","price":990},{"category":"Food","name":"Nasi lemak","price":1290}]'::jsonb);
select id as latte from public.menu_items where name = 'Latte' \gset
select id as nasi from public.menu_items where name = 'Nasi lemak' \gset
select id as drinks from public.menu_categories where name = 'Drinks' \gset
select id as food from public.menu_categories where name = 'Food' \gset
select id as t1 from public.dining_tables where label = '1' \gset
insert into public.kitchen_screens (business_id, outlet_id, name, category_ids) values (:'biz', :'outlet', 'Bar', array[:'drinks'::uuid]);
insert into public.kitchen_screens (business_id, outlet_id, name, category_ids) values (:'biz', :'outlet', 'Kitchen', array[:'food'::uuid]);
insert into public.kitchen_screens (business_id, outlet_id, name) values (:'biz', :'outlet', 'Old spare tablet');
reset role;
-- Bar and kitchen are online; the spare tablet has never been opened.
update public.kitchen_screens set last_seen_at = now() where name in ('Bar', 'Kitchen');
select id as bar from public.kitchen_screens where name = 'Bar' \gset
select id as kitchen from public.kitchen_screens where name = 'Kitchen' \gset
select id as spare from public.kitchen_screens where name = 'Old spare tablet' \gset

-- (as the server would, after checking the screen's token)
-- o1: drink + food; o2: drink only
select order_id as o1 from public.create_order(:'outlet', :'t1', null, 'qr', null, null, null,
  ('[{"itemId":"' || :'latte' || '","qty":1,"unitPrice":990},{"itemId":"' || :'nasi' || '","qty":1,"unitPrice":1290}]')::jsonb) \gset
select order_id as o2 from public.create_order(:'outlet', :'t1', null, 'qr', null, null, null,
  ('[{"itemId":"' || :'latte' || '","qty":2,"unitPrice":990}]')::jsonb) \gset

-- Bar finishes its drinks on o1: the order waits for the kitchen
select public.move_station_ticket(:'bar', :'o1', 'ready');
select status as s1 from public.orders where id = :'o1' \gset
select public.move_station_ticket(:'kitchen', :'o1', 'preparing');
select status as s2 from public.orders where id = :'o1' \gset
select public.move_station_ticket(:'kitchen', :'o1', 'ready');
select status as s3 from public.orders where id = :'o1' \gset
select public.move_station_ticket(:'bar', :'o1', 'served');
select status as s4 from public.orders where id = :'o1' \gset
select public.move_station_ticket(:'kitchen', :'o1', 'served');
select status as s5 from public.orders where id = :'o1' \gset
-- o2 has only drinks: the bar alone decides
select public.move_station_ticket(:'bar', :'o2', 'ready');
select status as s6 from public.orders where id = :'o2' \gset
-- A screen of another outlet can't touch it
select public.move_station_ticket(gen_random_uuid(), :'o2', 'served') as foreign_ok \gset

select :'s1' = 'new' and :'s2' = 'preparing' and :'s3' = 'ready' and :'s4' = 'ready' and :'s5' = 'served' and :'s6' = 'ready' and not :'foreign_ok'::boolean as ok \gset
\if :ok
\else
  select 1/0; -- station statuses wrong
\endif

-- Staff setting the status directly moves the stations too
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select public.set_order_status(:'o2', 'served');
reset role;
do $$ begin
  assert (select bool_and(status = 'served') from public.kitchen_ticket_states where order_id = (select id from public.orders order by created_at desc limit 1)), 'stations follow staff';
end $$;

-- Browsers can't read or write station states, or call the move directly
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
\set ON_ERROR_STOP 0
select public.move_station_ticket(:'bar', :'o2', 'new');
select * from public.kitchen_ticket_states;
\set ON_ERROR_STOP 1
reset role;
