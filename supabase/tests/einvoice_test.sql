-- Tax invoice requests: server writes only, checked per bill; owner/manager read and mark issued; others see nothing.
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'owner@test'),
  ('00000000-0000-0000-0000-00000000000b', 'other@test'),
  ('00000000-0000-0000-0000-00000000000c', 'staff@test');
create or replace function pg_temp.as_user(p uuid) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', coalesce(p::text, ''), false); end $$;
create or replace function pg_temp.ok(c boolean, m text) returns void language plpgsql as $$
begin if not coalesce(c, false) then raise exception 'assert failed: %', m; end if; end $$;
create or replace function pg_temp.hint(q text) returns text language plpgsql as $$
declare h text;
begin execute q; return 'none'; exception when others then get stacked diagnostics h = pg_exception_hint; return coalesce(nullif(h, ''), 'error'); end $$;
grant execute on all functions in schema pg_temp to authenticated, anon;

set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select public.create_business('Leafy', 'Bangsar') as biz \gset
select id as outlet from public.outlets where business_id = :'biz' \gset
-- Owner switches it on with the café's details
update public.outlets set einvoice_on = true, einvoice_seller = '{"tin":"C2584563202","msic":"56101","activity":"Cafe"}' where id = :'outlet';
reset role;
select pg_temp.ok((select einvoice_on from public.outlets where id = :'outlet'), 'owner switched it on');
insert into public.business_members (business_id, user_id, role) values (:'biz', '00000000-0000-0000-0000-00000000000c', 'cashier');

insert into public.bills (business_id, outlet_id, receipt_no, table_label, method_id, method_name, is_cash, currency, service_bp, sst_bp, subtotal, service_charge, sst, rounding, total, order_nos, items)
values (:'biz', :'outlet', '261201-001', '3', 'cash', 'Cash', true, 'MYR', 0, 0, 1000, 0, 0, 0, 1000, '{Q001}', '[]') returning id as bill \gset
insert into public.bills (business_id, outlet_id, receipt_no, table_label, method_id, method_name, is_cash, currency, service_bp, sst_bp, subtotal, service_charge, sst, rounding, total, order_nos, items, paid_at)
values (:'biz', :'outlet', '261001-001', '3', 'cash', 'Cash', true, 'MYR', 0, 0, 1000, 0, 0, 0, 1000, '{Q002}', '[]', now() - interval '45 days') returning id as old_bill \gset
insert into public.bills (business_id, outlet_id, receipt_no, table_label, method_id, method_name, is_cash, currency, service_bp, sst_bp, subtotal, service_charge, sst, rounding, total, order_nos, items, voided_at)
values (:'biz', :'outlet', '261201-002', '3', 'cash', 'Cash', true, 'MYR', 0, 0, 1000, 0, 0, 0, 1000, '{Q003}', '[]', now()) returning id as void_bill \gset

-- Customers and staff can't call it or write directly
set role anon;
select pg_temp.ok(pg_temp.hint(format($q$select public.request_invoice(%L, '{"name":"Ali"}')$q$, :'bill')) = 'error', 'anon cannot request directly');
reset role;
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select pg_temp.ok(pg_temp.hint(format($q$insert into public.invoice_requests (business_id, outlet_id, bill_id, country, buyer) values (%L, %L, %L, 'MY', '{"name":"x"}')$q$, :'biz', :'outlet', :'bill')) = 'error', 'no direct insert');
reset role;

-- Server: rules
select pg_temp.ok(pg_temp.hint(format($q$select public.request_invoice(%L, '{"name":"Ali"}')$q$, :'old_bill')) = 'closed', 'last month is closed');
select pg_temp.ok(pg_temp.hint(format($q$select public.request_invoice(%L, '{"name":"Ali"}')$q$, :'void_bill')) = 'voided', 'voided receipt refused');
select pg_temp.ok(pg_temp.hint(format($q$select public.request_invoice(%L, '{"name":" "}')$q$, :'bill')) = 'invalid', 'buyer name needed');
select pg_temp.ok(pg_temp.hint($q$select public.request_invoice(gen_random_uuid(), '{"name":"Ali"}')$q$) = 'not_found', 'unknown receipt');
select public.request_invoice(:'bill', '{"type":"individual","name":"Ali","idType":"NRIC","idNo":"900101145678"}') as req \gset
select pg_temp.ok((select country = 'MY' and status = 'new' from public.invoice_requests where id = :'req'), 'saved as Malaysian request');
select pg_temp.ok(pg_temp.hint(format($q$select public.request_invoice(%L, '{"name":"Ali"}')$q$, :'bill')) = 'exists', 'one request per receipt');
update public.outlets set einvoice_on = false where id = :'outlet';
insert into public.bills (business_id, outlet_id, receipt_no, table_label, method_id, method_name, is_cash, currency, service_bp, sst_bp, subtotal, service_charge, sst, rounding, total, order_nos, items)
values (:'biz', :'outlet', '261201-003', '3', 'cash', 'Cash', true, 'MYR', 0, 0, 1000, 0, 0, 0, 1000, '{Q004}', '[]') returning id as bill3 \gset
select pg_temp.ok(pg_temp.hint(format($q$select public.request_invoice(%L, '{"name":"Ali"}')$q$, :'bill3')) = 'off', 'switched off: refused');
update public.outlets set einvoice_on = true where id = :'outlet';
update public.bills set currency = 'IDR' where id = :'bill3';
select pg_temp.ok(pg_temp.hint(format($q$select public.request_invoice(%L, '{"name":"Ali"}')$q$, :'bill3')) = 'off', 'rupiah has no request');

-- Owner reads and marks issued; staff and other businesses see nothing; buyer details can't be edited
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select pg_temp.ok((select count(*) from public.invoice_requests) = 1, 'owner sees the request');
update public.invoice_requests set status = 'issued', issued_ref = 'MYINV-123', issued_at = now() where id = :'req';
select pg_temp.ok((select status = 'issued' and issued_ref = 'MYINV-123' from public.invoice_requests where id = :'req'), 'owner marked issued');
select pg_temp.ok(pg_temp.hint(format($q$update public.invoice_requests set buyer = '{"name":"x"}' where id = %L$q$, :'req')) = 'error', 'buyer details locked');
select pg_temp.ok(pg_temp.hint(format($q$delete from public.invoice_requests where id = %L$q$, :'req')) = 'error', 'no delete');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
select pg_temp.ok((select count(*) from public.invoice_requests) = 0, 'staff cannot see buyer IDs');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
select pg_temp.ok((select count(*) from public.invoice_requests) = 0, 'other business sees nothing');
update public.invoice_requests set status = 'new';
reset role;
select pg_temp.ok((select status = 'issued' from public.invoice_requests where id = :'req'), 'stranger could not change it');
