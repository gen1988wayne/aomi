-- Kitchen screens, order status moves, line categories.
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'owner@test'),
  ('00000000-0000-0000-0000-00000000000b', 'other@test'),
  ('00000000-0000-0000-0000-00000000000e', 'kitchen@test');

create or replace function pg_temp.as_user(p uuid) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', coalesce(p::text, ''), false); end $$;
grant execute on all functions in schema pg_temp to authenticated, anon, service_role;

set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select public.create_business('Leafy', 'Bangsar') as biz \gset
select id as outlet from public.outlets where business_id = :'biz' \gset
insert into public.business_members (business_id, user_id, role) values (:'biz', '00000000-0000-0000-0000-00000000000e', 'kitchen');
select public.import_menu_items(:'outlet', '[{"category":"Drinks","name":"Latte","price":990},{"category":"Food","name":"Nasi lemak","price":1290}]'::jsonb);
select id as latte from public.menu_items where name = 'Latte' \gset
select id as nasi from public.menu_items where name = 'Nasi lemak' \gset
select id as drinks from public.menu_categories where name = 'Drinks' \gset
select id as t1 from public.dining_tables where label = '1' \gset

-- Owner adds a bar screen showing drinks only
insert into public.kitchen_screens (business_id, outlet_id, name, sound, category_ids) values (:'biz', :'outlet', 'Bar', 'bell', array[:'drinks'::uuid]);
\set ON_ERROR_STOP 0
insert into public.kitchen_screens (business_id, outlet_id, name, token) values (:'biz', :'outlet', 'X', 'guessable');
update public.kitchen_screens set token = 'guessable';
\set ON_ERROR_STOP 1
reset role;

set role service_role;
select order_id as o1 from public.create_order(:'outlet', :'t1', null, 'qr', null, null, null,
  ('[{"itemId":"' || :'latte' || '","qty":1,"unitPrice":990},{"itemId":"' || :'nasi' || '","qty":1,"unitPrice":1290}]')::jsonb) \gset
reset role;

do $$ begin
  assert (select count(*) from public.kitchen_screens) = 1, 'one screen';
  assert (select token ~ '^[A-Za-z0-9_-]{22}$' from public.kitchen_screens), 'random token';
  assert (select count(*) from public.order_lines l join public.menu_categories c on c.id = l.category_id where c.name = 'Drinks') = 1, 'line category snapshot';
end $$;

-- Kitchen staff: moves order, cannot manage screens
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000e');
select public.set_order_status(:'o1', 'preparing');
\set ON_ERROR_STOP 0
insert into public.kitchen_screens (business_id, outlet_id, name) values (:'biz', :'outlet', 'Kitchen hack');
\set ON_ERROR_STOP 1
update public.kitchen_screens set name = 'hacked';
do $$ begin
  assert (select count(*) from public.kitchen_screens) = 1, 'kitchen staff sees screens';
end $$;

-- Other business cannot move it or see screens
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
\set ON_ERROR_STOP 0
select public.set_order_status(:'o1', 'served');
\set ON_ERROR_STOP 1
do $$ begin assert (select count(*) from public.kitchen_screens) = 0, 'other business sees no screens'; end $$;
reset role;

do $$ begin
  assert (select status from public.orders) = 'preparing', 'kitchen moved to preparing; other business could not';
  assert (select name from public.kitchen_screens) = 'Bar', 'kitchen staff cannot rename screen';
  assert (select count(*) from public.kitchen_screens where token = 'guessable') = 0, 'token not settable';
end $$;
