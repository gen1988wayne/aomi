-- Order creation, numbering, guards and visibility.
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'owner@test'),
  ('00000000-0000-0000-0000-00000000000b', 'other@test');

create or replace function pg_temp.as_user(p uuid) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', coalesce(p::text, ''), false); end $$;
grant execute on all functions in schema pg_temp to authenticated, anon, service_role;

set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select public.create_business('Leafy', 'Bangsar') as biz \gset
select id as outlet from public.outlets where business_id = :'biz' \gset
select public.import_menu_items(:'outlet', '[{"category":"Coffee","name":"Latte","name_zh":"拿铁","price":990},{"category":"Coffee","name":"Kopi O","price":350,"soldOut":true}]'::jsonb);
select id as latte from public.menu_items where name = 'Latte' \gset
select id as kopi from public.menu_items where name = 'Kopi O' \gset
select id as t3 from public.dining_tables where label = '3' \gset
reset role;

-- Customers and staff cannot call create_order directly
set role anon;
\set ON_ERROR_STOP 0
select * from public.create_order(:'outlet', :'t3', null, 'qr', null, gen_random_uuid(), null, '[]');
\set ON_ERROR_STOP 1
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
\set ON_ERROR_STOP 0
select * from public.create_order(:'outlet', :'t3', null, 'pos', null, null, null, '[]');
insert into public.orders (business_id, outlet_id, table_label, order_no, source, subtotal) values (:'biz', :'outlet', '3', 'X', 'pos', 0);
\set ON_ERROR_STOP 1
reset role;
do $$ begin assert (select count(*) from public.orders) = 0, 'no direct order creation'; end $$;

-- Server (service role) creates orders
set role service_role;
select order_no as no1 from public.create_order(:'outlet', :'t3', null, 'qr', null, gen_random_uuid(), null,
  ('[{"itemId":"' || :'latte' || '","qty":2,"unitPrice":1190,"options":[{"group":"Size","choice":"Large","price":200}],"note":"less ice"}]')::jsonb) \gset
select order_no as no2 from public.create_order(:'outlet', null, 'Takeaway 12', 'pos', 'Ali', null, '00000000-0000-0000-0000-00000000000a',
  ('[{"itemId":"' || :'latte' || '","qty":1,"unitPrice":990}]')::jsonb) \gset
\set ON_ERROR_STOP 0
-- sold out, foreign item, empty, unknown table → rejected, nothing saved
select * from public.create_order(:'outlet', :'t3', null, 'qr', null, null, null, ('[{"itemId":"' || :'kopi' || '","qty":1,"unitPrice":350}]')::jsonb);
select * from public.create_order(:'outlet', :'t3', null, 'qr', null, null, null, ('[{"itemId":"' || gen_random_uuid() || '","qty":1,"unitPrice":350}]')::jsonb);
select * from public.create_order(:'outlet', :'t3', null, 'qr', null, null, null, '[]');
select * from public.create_order(:'outlet', gen_random_uuid(), null, 'qr', null, null, null, ('[{"itemId":"' || :'latte' || '","qty":1,"unitPrice":990}]')::jsonb);
select * from public.create_order(:'outlet', :'t3', null, 'qr', null, null, null, ('[{"itemId":"' || :'latte' || '","qty":51,"unitPrice":990}]')::jsonb);
\set ON_ERROR_STOP 1
reset role;
select (:'no1' = 'Q001' and :'no2' = 'C002') as numbering_ok \gset
\if :numbering_ok
\else
  select 1/0; -- order numbers wrong
\endif
do $$ begin
  assert (select count(*) from public.orders) = 2, 'only valid orders saved';
  assert (select subtotal from public.orders where order_no = 'Q001') = 2380, 'subtotal = 2 x 11.90';
  assert (select table_label from public.orders where order_no = 'Q001') = '3', 'table label from table';
  assert (select table_label || '|' || customer_name from public.orders where order_no = 'C002') = 'Takeaway 12|Ali', 'counter order';
  assert (select name_zh || '|' || note || '|' || (options -> 0 ->> 'choice') from public.order_lines where unit_price = 1190) = '拿铁|less ice|Large', 'line snapshot';
  assert (select last from public.daily_counters) = 2, 'counter at 2 (rolled back failures do not use numbers)';
end $$;

-- Rate limit: 10 QR orders per table per 10 minutes
set role service_role;
select count(*) from (select public.create_order(:'outlet', :'t3', null, 'qr', null, null, null, ('[{"itemId":"' || :'latte' || '","qty":1,"unitPrice":990}]')::jsonb) from generate_series(1, 9)) x;
\set ON_ERROR_STOP 0
select * from public.create_order(:'outlet', :'t3', null, 'qr', null, null, null, ('[{"itemId":"' || :'latte' || '","qty":1,"unitPrice":990}]')::jsonb);
\set ON_ERROR_STOP 1
reset role;
do $$ begin assert (select count(*) from public.orders where table_label = '3') = 10, 'rate limit at 10'; end $$;

-- Staff of the outlet read orders; other businesses don't
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
do $$ begin
  assert (select count(*) from public.orders) = 11, 'owner sees orders';
  assert (select count(*) from public.order_lines) = 11, 'owner sees lines';
end $$;
\set ON_ERROR_STOP 0
update public.orders set subtotal = 0;
\set ON_ERROR_STOP 1
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
do $$ begin
  assert (select count(*) from public.orders) = 0, 'other business sees no orders';
  assert (select count(*) from public.order_lines) = 0, 'other business sees no lines';
end $$;
reset role;
do $$ begin assert (select min(subtotal) from public.orders) > 0, 'staff cannot edit orders directly'; end $$;
