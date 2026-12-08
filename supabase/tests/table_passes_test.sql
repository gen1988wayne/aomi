-- Timed table QR: create/end by staff, expiry by time, by payment, and permanent-QR switch.
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'owner@test'),
  ('00000000-0000-0000-0000-00000000000d', 'stranger@test');
create or replace function pg_temp.as_user(p uuid) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', coalesce(p::text, ''), false); end $$;
create or replace function pg_temp.ok(c boolean, m text) returns void language plpgsql as $$
begin if not coalesce(c, false) then raise exception 'assert failed: %', m; end if; end $$;
grant execute on all functions in schema pg_temp to authenticated, anon;

set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select public.create_business('Leafy', 'Bangsar') as biz \gset
select id as outlet from public.outlets limit 1 \gset
insert into public.dining_tables (business_id, outlet_id, label) values (:'biz', :'outlet', 'Patio');
select id as tbl, qr_token as perm from public.dining_tables where label = 'Patio' \gset
select token as p1 from public.create_table_pass(:'tbl', 2) \gset
select token as p2 from public.create_table_pass(:'tbl', 3, true) \gset
\set ON_ERROR_STOP 0
select public.create_table_pass(:'tbl', 0);
select public.create_table_pass(:'tbl', 99);
\set ON_ERROR_STOP 1
-- Stranger can't print or end, and sees no passes
select pg_temp.as_user('00000000-0000-0000-0000-00000000000d');
\set ON_ERROR_STOP 0
select public.create_table_pass(:'tbl', 2);
select public.end_table_passes(:'tbl');
select public.resolve_table_token(:'p2');
\set ON_ERROR_STOP 1
do $$ begin assert (select count(*) from public.table_passes) = 0, 'stranger sees no passes'; end $$;
reset role;
select pg_temp.ok((select expired from public.resolve_table_token(:'p1')), 'printing a new QR ends the earlier one');
select pg_temp.ok(not (select expired from public.resolve_table_token(:'p2')), 'new timed QR works');
select pg_temp.ok((select timed and until_paid from public.resolve_table_token(:'p2')), 'timed + until paid');
select pg_temp.ok(not (select expired from public.resolve_table_token(:'perm')), 'permanent QR works');
select pg_temp.ok((select count(*) from public.resolve_table_token('nope')) = 0, 'unknown token');
-- Paid bill after the pass → "until paid" pass ends
insert into public.bills (business_id, outlet_id, receipt_no, table_label, method_id, is_cash, currency, service_bp, sst_bp, subtotal, service_charge, sst, rounding, total, order_nos, items)
values (:'biz', :'outlet', '261202-001', 'Patio', 'cash', true, 'MYR', 0, 0, 100, 0, 0, 0, 100, '{}', '[]');
select pg_temp.ok((select expired from public.resolve_table_token(:'p2')), 'until-paid QR ends after payment');
-- Time runs out
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select token as p3 from public.create_table_pass(:'tbl', 1) \gset
select token as p4 from public.create_table_pass(:'tbl', 4) \gset
reset role;
update public.table_passes set ended_at = null where token = :'p3';
update public.table_passes set expires_at = now() - interval '1 minute' where token = :'p3';
select pg_temp.ok((select expired from public.resolve_table_token(:'p3')), 'timed QR ends at its time');
-- End now
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select public.end_table_passes(:'tbl');
reset role;
select pg_temp.ok((select expired from public.resolve_table_token(:'p4')), 'End now works');
-- Permanent QR switched off
update public.outlets set features = features || '{"permanentQr": false}';
select pg_temp.ok((select expired from public.resolve_table_token(:'perm')), 'permanent QR off → expired');
