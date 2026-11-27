-- Menu RLS, integrity and bulk import.
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'owner@test'),
  ('00000000-0000-0000-0000-00000000000b', 'other@test'),
  ('00000000-0000-0000-0000-00000000000c', 'cashier@test'),
  ('00000000-0000-0000-0000-00000000000e', 'kitchen@test');

create or replace function pg_temp.as_user(p uuid) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', coalesce(p::text, ''), false); end $$;
grant execute on all functions in schema pg_temp to authenticated, anon;

set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select public.create_business('Leafy Lane Cafe', 'Bangsar') as biz \gset
select id as outlet from public.outlets where business_id = :'biz' \gset
insert into public.business_members (business_id, user_id, role) values
  (:'biz', '00000000-0000-0000-0000-00000000000c', 'cashier'),
  (:'biz', '00000000-0000-0000-0000-00000000000e', 'kitchen');

-- Owner bulk-imports 3 items into 2 categories (one category given twice in different case)
select public.import_menu_items(:'outlet', '[
  {"category":"Coffee","name":"Latte","name_zh":"拿铁","price":990,
   "optionGroups":[{"name":"Size","required":true,"maxPicks":1,"choices":[{"name":"Regular","price":0},{"name":"Large","price":200}]}]},
  {"category":"coffee","name":"Kopi O","price":350},
  {"category":"Toast","name":"Kaya toast","price":650,"soldOut":true}
]'::jsonb) as n \gset
reset role;
do $$ begin
  assert (select count(*) from public.menu_items) = 3, '3 items imported';
  assert (select count(*) from public.menu_categories) = 2, 'categories matched case-insensitively';
  assert (select sold_out from public.menu_items where name = 'Kaya toast'), 'sold out imported';
  assert (select option_groups -> 0 ->> 'name' from public.menu_items where name = 'Latte') = 'Size', 'options imported';
end $$;

-- A bad item rolls back the whole import
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
\set ON_ERROR_STOP 0
select public.import_menu_items(:'outlet', '[{"name":"Good","price":100},{"name":"Bad","price":-1}]'::jsonb);
select public.import_menu_items(:'outlet', '[{"name":"Bad options","price":100,"optionGroups":[{"name":"Size","required":true,"maxPicks":0,"choices":[]}]}]'::jsonb);
insert into public.menu_items (business_id, outlet_id, name, price, option_groups)
  values (:'biz', :'outlet', 'Float price', 100, '[{"name":"S","required":false,"maxPicks":1,"choices":[{"name":"x","price":1.5}]}]');
\set ON_ERROR_STOP 1
reset role;
do $$ begin
  assert (select count(*) from public.menu_items) = 3, 'failed imports saved nothing';
end $$;

-- Option group shape checks
do $$ begin
  assert public.valid_option_groups('[]');
  assert public.valid_option_groups('[{"name":"Size","required":true,"maxPicks":2,"choices":[{"name":"L","price":200}]}]');
  assert not public.valid_option_groups('{}');
  assert not public.valid_option_groups('[{"name":"","required":true,"maxPicks":1,"choices":[{"name":"L","price":0}]}]');
  assert not public.valid_option_groups('[{"name":"S","required":"yes","maxPicks":1,"choices":[{"name":"L","price":0}]}]');
  assert not public.valid_option_groups('[{"name":"S","required":true,"maxPicks":21,"choices":[{"name":"L","price":0}]}]');
  assert not public.valid_option_groups('[{"name":"S","required":true,"maxPicks":1,"choices":[{"name":"L","price":-5}]}]');
end $$;

-- Cashier: reads menu, can switch sold-out, cannot edit prices or import
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
select id as latte from public.menu_items where name = 'Latte' \gset
select public.set_sold_out(:'latte', true);
update public.menu_items set price = 1 where id = :'latte';
\set ON_ERROR_STOP 0
select public.import_menu_items(:'outlet', '[{"name":"Cashier item","price":1}]'::jsonb);
\set ON_ERROR_STOP 1
do $$ begin
  assert (select count(*) from public.menu_items) = 3, 'cashier reads menu';
end $$;
reset role;
do $$ begin
  assert (select sold_out from public.menu_items where name = 'Latte'), 'cashier switched sold out';
  assert (select price from public.menu_items where name = 'Latte') = 990, 'cashier cannot change price';
  assert (select count(*) from public.menu_items where name = 'Cashier item') = 0, 'cashier cannot import';
end $$;

-- Kitchen staff cannot switch sold-out
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000e');
\set ON_ERROR_STOP 0
select public.set_sold_out(:'latte', false);
\set ON_ERROR_STOP 1
reset role;
do $$ begin
  assert (select sold_out from public.menu_items where name = 'Latte'), 'kitchen cannot switch sold out';
end $$;

-- Another business sees nothing and cannot write or import
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
select public.create_business('Heiya', '') as other \gset
select id as other_outlet from public.outlets where business_id = :'other' \gset
do $$ begin
  assert (select count(*) from public.menu_items) = 0, 'other business sees no items';
  assert (select count(*) from public.menu_categories) = 0, 'other business sees no categories';
end $$;
update public.menu_items set price = 1;
delete from public.menu_items;
\set ON_ERROR_STOP 0
select public.import_menu_items(:'outlet', '[{"name":"Spam","price":1}]'::jsonb);
select public.set_sold_out(:'latte', false);
-- item in own business pointing at the other business's outlet
insert into public.menu_items (business_id, outlet_id, name, price) values (:'other', :'outlet', 'Cross', 1);
\set ON_ERROR_STOP 1
-- category from another outlet
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select id as coffee from public.menu_categories where name = 'Coffee' \gset
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
\set ON_ERROR_STOP 0
insert into public.menu_items (business_id, outlet_id, category_id, name, price) values (:'other', :'other_outlet', :'coffee', 'Cross cat', 1);
\set ON_ERROR_STOP 1
reset role;
do $$ begin
  assert (select count(*) from public.menu_items where business_id = (select id from public.businesses where name like 'Leafy%')) = 3, 'leafy items untouched';
  assert (select price from public.menu_items where name = 'Latte') = 990, 'price untouched';
  assert (select count(*) from public.menu_items where name in ('Spam', 'Cross', 'Cross cat')) = 0, 'no cross-tenant items';
  assert (select sold_out from public.menu_items where name = 'Latte'), 'other business cannot switch sold out';
end $$;
