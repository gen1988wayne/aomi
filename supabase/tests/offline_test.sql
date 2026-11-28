-- Idempotent replays of queued offline actions.
insert into auth.users (id, email) values ('00000000-0000-0000-0000-00000000000a', 'owner@test'), ('00000000-0000-0000-0000-00000000000b', 'other@test');
create or replace function pg_temp.as_user(p uuid) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', coalesce(p::text, ''), false); end $$;
grant execute on all functions in schema pg_temp to authenticated, anon, service_role;

set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select public.create_business('Leafy', 'Bangsar') as biz \gset
select id as outlet from public.outlets where business_id = :'biz' \gset
select public.import_menu_items(:'outlet', '[{"name":"Latte","price":990},{"name":"Toast","price":650}]'::jsonb);
select id as latte from public.menu_items where name = 'Latte' \gset
select id as toast from public.menu_items where name = 'Toast' \gset
select id as t1 from public.dining_tables where label = '1' \gset
reset role;

-- Same order replayed 3 times → one order
set role service_role;
select order_no as no1 from public.create_order_ref('11111111-1111-4111-8111-111111111111', :'outlet', :'t1', null, 'pos', null, null, null,
  ('[{"itemId":"' || :'latte' || '","qty":2,"unitPrice":990},{"itemId":"' || :'toast' || '","qty":1,"unitPrice":650}]')::jsonb) \gset
select order_no as no2 from public.create_order_ref('11111111-1111-4111-8111-111111111111', :'outlet', :'t1', null, 'pos', null, null, null,
  ('[{"itemId":"' || :'latte' || '","qty":2,"unitPrice":990},{"itemId":"' || :'toast' || '","qty":1,"unitPrice":650}]')::jsonb) \gset
select order_no as no3 from public.create_order_ref('11111111-1111-4111-8111-111111111111', :'outlet', :'t1', null, 'pos', null, null, null, '[]'::jsonb) \gset
-- A QR customer orders on the same table while the till is offline
select order_id as qr from public.create_order(:'outlet', :'t1', null, 'qr', null, null, null, ('[{"itemId":"' || :'toast' || '","qty":1,"unitPrice":650}]')::jsonb) \gset
reset role;
select (:'no1' = :'no2' and :'no2' = :'no3') as same_no \gset
\if :same_no
\else
  select 1/0; -- replay created a different order
\endif
do $$ begin assert (select count(*) from public.orders where client_ref is not null) = 1, 'one order from three replays'; end $$;

-- Offline full payment of the offline order only (by orderRef + position), replayed twice
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select public.pay_bill_ref('22222222-2222-4222-8222-222222222222', :'outlet', '1',
  '[{"orderRef":"11111111-1111-4111-8111-111111111111","position":1,"qty":2},{"orderRef":"11111111-1111-4111-8111-111111111111","position":2,"qty":1}]'::jsonb, false, 'cash', 5000) as b1 \gset
select public.pay_bill_ref('22222222-2222-4222-8222-222222222222', :'outlet', '1',
  '[{"orderRef":"11111111-1111-4111-8111-111111111111","position":1,"qty":2},{"orderRef":"11111111-1111-4111-8111-111111111111","position":2,"qty":1}]'::jsonb, false, 'cash', 5000) as b2 \gset
-- Other business cannot replay into Leafy
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
\set ON_ERROR_STOP 0
select public.pay_bill_ref('33333333-3333-4333-8333-333333333333', :'outlet', '1', null, false, 'cash', null);
\set ON_ERROR_STOP 1
reset role;
select (:'b1' = :'b2') as same_bill \gset
\if :same_bill
\else
  select 1/0; -- replay created a second receipt
\endif
do $$ begin
  assert (select count(*) from public.bills) = 1, 'one receipt';
  assert (select not split and total = 2630 and receipt_no ~ '-001$' from public.bills), 'full (not split) receipt for the offline order: 2 x 9.90 + 6.50';
  assert (select count(*) from public.order_lines where bill_id is null) = 1, 'the QR toast that arrived meanwhile stays unpaid';
end $$;
