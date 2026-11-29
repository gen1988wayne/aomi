-- Equal split: shares add up, cash shares rounded, replay-safe, void takes the group.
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
update public.outlets set sst_bp = 600, service_charge_bp = 1000, cash_rounding = true where id = :'outlet';
select public.import_menu_items(:'outlet', '[{"name":"Platter","price":5000}]'::jsonb);
select id as platter from public.menu_items \gset
select id as t1 from public.dining_tables where label = '1' \gset
reset role;

-- Two orders, RM 100.00 subtotal → 116.60 with 10% service + 6% SST
set role service_role;
select public.create_order(:'outlet', :'t1', null, 'qr', null, null, null, ('[{"itemId":"' || :'platter' || '","qty":1,"unitPrice":5000}]')::jsonb);
select public.create_order(:'outlet', :'t1', null, 'qr', null, null, null, ('[{"itemId":"' || :'platter' || '","qty":1,"unitPrice":5000}]')::jsonb);
reset role;

set role authenticated;
-- Kitchen and other businesses can't take payments; bad input refused
select pg_temp.as_user('00000000-0000-0000-0000-00000000000e');
\set ON_ERROR_STOP 0
select public.pay_bill_equal(gen_random_uuid(), :'outlet', '1', array['cash', 'card']);
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
select public.pay_bill_equal(gen_random_uuid(), :'outlet', '1', array['cash', 'card']);
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select public.pay_bill_equal(gen_random_uuid(), :'outlet', '1', array['cash']);
select public.pay_bill_equal(gen_random_uuid(), :'outlet', '1', array['cash', 'bitcoin']);
select public.pay_bill_equal(gen_random_uuid(), :'outlet', '9', array['cash', 'card']);
\set ON_ERROR_STOP 1
do $$ begin assert (select count(*) from public.bills) = 0, 'refused splits left no bills'; end $$;

select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select '6c1f0d8e-2b7a-4c55-9d3e-0a1b2c3d4e5f' as ref \gset
select public.pay_bill_equal(:'ref', :'outlet', '1', array['cash', 'card', 'cash']) as ids \gset
select public.pay_bill_equal(:'ref', :'outlet', '1', array['cash', 'card', 'cash']) as ids_again \gset
reset role;

select :'ids' = :'ids_again' as replay_same \gset
\if :replay_same
\else
  select 1/0; -- replay made new bills
\endif
do $$
declare
  totals int[] := (select array_agg(total order by share_no) from public.bills);
  roundings int[] := (select array_agg(rounding order by share_no) from public.bills);
  first_id uuid := (select id from public.bills where share_no = 1);
begin
  assert (select count(*) from public.bills) = 3, 'three share receipts';
  assert totals = array[3885, 3887, 3885], format('share totals %s', totals);
  assert roundings = array[-2, 0, -1], format('roundings %s', roundings);
  assert (select sum(subtotal) from public.bills) = 10000, 'subtotals add up';
  assert (select sum(service_charge) from public.bills) = 1000, 'service adds up';
  assert (select sum(sst) from public.bills) = 660, 'sst adds up';
  assert (select count(distinct receipt_no) from public.bills) = 3, 'own receipt numbers';
  assert (select bool_and(split and share_count = 3 and jsonb_array_length(items) = 1 and (items -> 0 ->> 'qty')::int = 2) from public.bills), 'items on each share';
  assert (select count(*) from public.order_lines where bill_id = first_id) = 2, 'lines belong to share 1';
  assert (select count(*) from public.order_lines where bill_id is null) = 0, 'table fully paid';
end $$;

-- Nothing left to split now
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
\set ON_ERROR_STOP 0
select public.pay_bill_equal(gen_random_uuid(), :'outlet', '1', array['cash', 'card']);
\set ON_ERROR_STOP 1
-- Voiding share 2 voids all three and reopens the table
select id as share2 from public.bills where share_no = 2 \gset
select public.void_bill(:'share2', 'wrongMethod');
reset role;
do $$ begin
  assert (select count(*) from public.bills where voided_at is null) = 0, 'whole group voided';
  assert (select count(*) from public.order_lines where bill_id is null) = 2, 'items back on the table';
end $$;

-- Ordinary void still voids one receipt only
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select public.pay_bill(:'outlet', '1', null, 'card') as whole \gset
select public.void_bill(:'whole', 'wrongMethod');
reset role;
do $$ begin
  assert (select count(*) from public.bills where voided_at is not null) = 4, 'four voided receipts';
  assert (select count(*) from public.order_lines where bill_id is null) = 2, 'items back again';
end $$;
