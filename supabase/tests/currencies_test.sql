-- Baht, rupiah and dong: currency check, cash rounding, points unit, billing currency, tax name.
insert into auth.users (id, email) values ('00000000-0000-0000-0000-00000000000a', 'owner@test');
create or replace function pg_temp.as_user(p uuid) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', coalesce(p::text, ''), false); end $$;
create or replace function pg_temp.ok(c boolean, m text) returns void language plpgsql as $$
begin if not coalesce(c, false) then raise exception 'assert failed: %', m; end if; end $$;
create or replace function pg_temp.fails(q text) returns boolean language plpgsql as $$
begin execute q; return false; exception when others then return true; end $$;
grant execute on all functions in schema pg_temp to authenticated, anon;

-- Cash rounding per currency.
select pg_temp.ok((public.calc_totals(1288, 0, 0, true, 'MYR', true)).total = 1290, 'RM rounds to 5 sen');
select pg_temp.ok((public.calc_totals(12012, 0, 0, true, 'THB', true)).total = 12000, 'baht rounds to 25 satang (down)');
select pg_temp.ok((public.calc_totals(12013, 0, 0, true, 'THB', true)).total = 12025, 'baht rounds to 25 satang (up)');
select pg_temp.ok((public.calc_totals(37450, 0, 0, true, 'IDR', true)).total = 37500, 'rupiah rounds to Rp100');
select pg_temp.ok((public.calc_totals(45500, 0, 0, true, 'VND', true)).total = 46000, 'dong rounds to 1.000');
select pg_temp.ok((public.calc_totals(45500, 0, 0, true, 'VND', false)).total = 45500, 'no rounding for card');
select pg_temp.ok((public.calc_totals(37500, 0, 1000, false, 'IDR', false)).sst = 3750, 'PB1 10% in whole rupiah');
select pg_temp.ok(public.points_unit('IDR') = 1000 and public.points_unit('THB') = 100 and public.points_unit('MYR') = 100, 'points unit');

-- New business in rupiah: outlet in IDR, AOMI subscription in USD.
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select public.create_business('Warung Kopi', 'Bandung', 'IDR', 'id') as biz \gset
select pg_temp.ok((select currency = 'IDR' and tax_name = 'SST' from public.outlets where business_id = :'biz'), 'outlet in rupiah');
select pg_temp.ok((select billing_currency = 'USD' from public.businesses where id = :'biz'), 'pays AOMI in USD');
update public.outlets set tax_name = 'PB1' where business_id = :'biz';
select pg_temp.ok((select tax_name = 'PB1' from public.outlets where business_id = :'biz'), 'owner sets tax name');
select pg_temp.ok(pg_temp.fails(format($q$update public.outlets set tax_name = ' ' where business_id = %L$q$, :'biz')), 'empty tax name refused');
select pg_temp.ok(pg_temp.fails(format($q$update public.outlets set tax_name = 'A very long tax' where business_id = %L$q$, :'biz')), 'tax name max 12');
reset role;
select pg_temp.ok(pg_temp.fails($q$update public.outlets set currency = 'EUR'$q$), 'unknown currency refused');

-- Changing currency: before the first sale only.
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select id as outlet from public.outlets where business_id = :'biz' \gset
select public.set_outlet_currency(:'outlet', 'VND');
select pg_temp.ok((select currency = 'VND' from public.outlets where id = :'outlet'), 'currency changed before any sale');
select pg_temp.ok(pg_temp.fails(format($q$select public.set_outlet_currency(%L, 'EUR')$q$, :'outlet')), 'unknown currency refused by rpc');
reset role;
insert into public.bills (business_id, outlet_id, receipt_no, table_label, method_id, method_name, is_cash, currency, service_bp, sst_bp, subtotal, service_charge, sst, rounding, total, order_nos, items)
  select business_id, id, '261212-001', '1', 'cash', 'Cash', true, 'VND', 0, 0, 45000, 0, 0, 0, 45000, '{}', '[]' from public.outlets where id = :'outlet';
set role authenticated;
select pg_temp.ok(pg_temp.fails(format($q$select public.set_outlet_currency(%L, 'IDR')$q$, :'outlet')), 'currency locked after the first sale');
select pg_temp.as_user('00000000-0000-0000-0000-0000000000ff');
select pg_temp.ok(pg_temp.fails(format($q$select public.set_outlet_currency(%L, 'VND')$q$, :'outlet')), 'stranger cannot change currency');
reset role;
