-- Shifts: opening cash, cash in/out, expected vs counted.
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
select public.import_menu_items(:'outlet', '[{"name":"Latte","price":990}]'::jsonb);
select id as latte from public.menu_items \gset
select id as t1 from public.dining_tables where label = '1' \gset
select id as t2 from public.dining_tables where label = '2' \gset

-- Open with RM 200 float; a second open is refused
select public.open_shift(:'outlet', 20000) as shift \gset
\set ON_ERROR_STOP 0
select public.open_shift(:'outlet', 100);
select public.add_cash_movement(:'shift', 'in', 0, 'zero');
select public.add_cash_movement(:'shift', 'out', 500, '  ');
\set ON_ERROR_STOP 1
select public.add_cash_movement(:'shift', 'in', 5000, 'Extra change from bank');
select public.add_cash_movement(:'shift', 'out', 1250, 'Ice from supplier');
reset role;

-- Sales: table 1 cash (2 x 9.90 = 19.80), table 2 card (9.90); one more cash bill later voided
set role service_role;
select public.create_order(:'outlet', :'t1', null, 'qr', null, null, null, ('[{"itemId":"' || :'latte' || '","qty":2,"unitPrice":990}]')::jsonb);
select public.create_order(:'outlet', :'t2', null, 'qr', null, null, null, ('[{"itemId":"' || :'latte' || '","qty":1,"unitPrice":990}]')::jsonb);
reset role;
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select public.pay_bill(:'outlet', '1', null, 'cash', 2000);
select public.pay_bill(:'outlet', '2', null, 'card');
reset role;
set role service_role;
select public.create_order(:'outlet', :'t1', null, 'qr', null, null, null, ('[{"itemId":"' || :'latte' || '","qty":1,"unitPrice":990}]')::jsonb);
reset role;
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select public.pay_bill(:'outlet', '1', null, 'cash') as voided_bill \gset
select public.void_bill(:'voided_bill', 'wrongMethod');

-- Live summary: 200 + 19.80 (cash, rounding none: 19.80 is a 5-sen multiple) + 50 - 12.50 = 257.30
select public.shift_summary(:'shift') as live \gset
-- Kitchen staff can't run the till's shift
select pg_temp.as_user('00000000-0000-0000-0000-00000000000e');
\set ON_ERROR_STOP 0
select public.close_shift(:'shift', 1);
select public.add_cash_movement(:'shift', 'out', 100000, 'steal');
-- other business can't even read it
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
select public.shift_summary(:'shift');
select public.close_shift(:'shift', 1);
\set ON_ERROR_STOP 1
do $$ begin assert (select count(*) from public.shifts) = 0, 'other business sees no shifts'; end $$;

-- Close: counted RM 255.00 → RM 2.30 short
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select public.close_shift(:'shift', 25500, 'Two coins missing') as closed \gset
\set ON_ERROR_STOP 0
select public.close_shift(:'shift', 1);
select public.add_cash_movement(:'shift', 'in', 100, 'late');
\set ON_ERROR_STOP 1
-- A sale after closing does not change the closed shift
reset role;
set role service_role;
select public.create_order(:'outlet', :'t2', null, 'qr', null, null, null, ('[{"itemId":"' || :'latte' || '","qty":1,"unitPrice":990}]')::jsonb);
reset role;
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select public.pay_bill(:'outlet', '2', null, 'cash');
select public.shift_summary(:'shift') as after \gset
-- A new shift can open now
select public.open_shift(:'outlet', 15000) as shift2 \gset
reset role;

select (:'live'::jsonb ->> 'expectedCash')::int = 25730
   and (:'live'::jsonb ->> 'cashSales')::int = 1980
   and (:'live'::jsonb ->> 'cashIn')::int = 5000
   and (:'live'::jsonb ->> 'cashOut')::int = 1250
   and (:'live'::jsonb ->> 'receipts')::int = 2
   and (:'live'::jsonb ->> 'voids')::int = 1
   and jsonb_array_length(:'live'::jsonb -> 'methods') = 2 as live_ok \gset
\if :live_ok
\else
  select 1/0; -- live summary wrong
\endif
select (:'closed'::jsonb ->> 'expectedCash')::int = 25730
   and (:'closed'::jsonb ->> 'countedCash')::int = 25500
   and (:'closed'::jsonb ->> 'difference')::int = -230
   and :'closed'::jsonb ->> 'closeNote' = 'Two coins missing'
   and (:'after'::jsonb ->> 'expectedCash')::int = 25730
   and (:'after'::jsonb ->> 'cashSales')::int = 1980 as closed_ok \gset
\if :closed_ok
\else
  select 1/0; -- close figures wrong or changed after close
\endif
do $$ begin
  assert (select count(*) from public.shifts where closed_at is null) = 1, 'one new open shift';
  assert (select count(*) from public.cash_movements) = 2, 'only the two valid movements';
end $$;
