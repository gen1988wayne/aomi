-- Payment screenshots: only payment staff can view them; finished ones are cleaned up by the server.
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
select public.import_menu_items(:'outlet', '[{"name":"Latte","price":1200}]'::jsonb);
select id as latte from public.menu_items where name = 'Latte' \gset
insert into public.pickup_settings (outlet_id, business_id, enabled, pay_qr_path) values (:'outlet', :'biz', true, :'biz' || '/' || :'outlet' || '/tng.png');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
select public.create_business('Other', 'KL') as other_biz \gset
reset role;
select public.member_join(:'biz', :'outlet', '+60123456789', 'Ali', null, 'scrypt$hash', false) as ali \gset
\set lines '[{"itemId":"' :latte '","qty":1,"unitPrice":1200}]'

-- Three pickups with screenshots
select pickup_id as p1 from public.place_pickup(:'outlet', :'ali', :'lines'::jsonb, 'asap', '') \gset
select pickup_id as p2 from public.place_pickup(:'outlet', :'ali', :'lines'::jsonb, 'asap', '') \gset
select pickup_id as p3 from public.place_pickup(:'outlet', :'ali', :'lines'::jsonb, 'asap', '') \gset
\set f1 :biz/:outlet/r1.jpg
\set f2 :biz/:outlet/r2.jpg
\set f3 :biz/:outlet/r3.jpg
select public.attach_pickup_receipt(:'p1', :'ali', :'f1');
select public.attach_pickup_receipt(:'p2', :'ali', :'f2');
select public.attach_pickup_receipt(:'p3', :'ali', :'f3');
insert into storage.objects (bucket_id, name) values ('pickup-receipts', :'f1');
grant select on storage.objects to authenticated;

-- Who can view: owner and cashier yes; kitchen and another business no
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
do $$ begin assert (select count(*) from storage.objects where bucket_id = 'pickup-receipts') = 1, 'owner sees the screenshot'; end $$;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
do $$ begin assert (select count(*) from storage.objects where bucket_id = 'pickup-receipts') = 1, 'cashier sees the screenshot'; end $$;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000e');
do $$ begin assert (select count(*) from storage.objects where bucket_id = 'pickup-receipts') = 0, 'kitchen cannot see payment screenshots'; end $$;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
do $$ begin assert (select count(*) from storage.objects where bucket_id = 'pickup-receipts') = 0, 'other business cannot see it'; end $$;
reset role;

-- p1 accepted 31 days ago (expired), p2 still waiting for the cashier (kept), p3 accepted 5 days ago (kept)
update public.pickup_orders set status = 'accepted', decided_at = now() - interval '31 days' where id = :'p1';
update public.pickup_orders set receipt_at = now() - interval '40 days' where id = :'p2';
update public.pickup_orders set status = 'accepted', decided_at = now() - interval '5 days' where id = :'p3';

-- Staff and customers can't call the cleanup functions
set role authenticated;
\set ON_ERROR_STOP 0
select * from public.expired_pickup_receipts(30, 100);
select public.forget_pickup_receipts(array[:'p1'::uuid], array[:'f1']);
\set ON_ERROR_STOP 1
reset role;
set role anon;
\set ON_ERROR_STOP 0
select * from public.expired_pickup_receipts(30, 100);
\set ON_ERROR_STOP 1
reset role;

set role service_role;
select string_agg(id::text, ',') = :'p1' as only_p1 from public.expired_pickup_receipts(30, 100) \gset
\if :only_p1
\else
  select 1/0; -- only the finished pickup older than 30 days
\endif
-- A changed path or an unfinished pickup is left alone; the right one is forgotten
select public.forget_pickup_receipts(array[:'p1'::uuid], array['wrong/path.jpg']) = 0 as wrong_ok,
       public.forget_pickup_receipts(array[:'p2'::uuid], array[:'f2']) = 0 as waiting_ok,
       public.forget_pickup_receipts(array[:'p1'::uuid], array[:'f1']) = 1 as forget_ok \gset
\if :wrong_ok
\else
  select 1/0; -- wrong path must change nothing
\endif
\if :waiting_ok
\else
  select 1/0; -- a pickup still waiting keeps its screenshot
\endif
\if :forget_ok
\else
  select 1/0; -- the expired screenshot is forgotten
\endif
reset role;
select (select receipt_path from public.pickup_orders where id = :'p1') is null
   and (select count(*) from public.pickup_orders where receipt_path is not null) = 2 as cleaned_ok \gset
\if :cleaned_ok
\else
  select 1/0; -- p1 cleared, p2 and p3 keep theirs
\endif
