-- Scanner phones: paired by token, scans go to the payment screen, feature can be switched off.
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
-- Owner pairs a phone; the cashier can't add phones
insert into public.scanner_devices (business_id, outlet_id, name) values (:'biz', :'outlet', 'Counter phone');
select token as tok, id as dev from public.scanner_devices \gset
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
\set ON_ERROR_STOP 0
insert into public.scanner_devices (business_id, outlet_id, name) values (:'biz', :'outlet', 'Sneaky');
\set ON_ERROR_STOP 1
-- Other business can't see the phone
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
do $$ begin assert (select count(*) from public.scanner_devices) = 0, 'other business sees no phones'; end $$;
reset role;
do $$ begin assert (select count(*) from public.scanner_devices) = 1, 'one phone'; end $$;

-- Customers can't call the phone functions directly; wrong token / junk codes refused
set role anon;
\set ON_ERROR_STOP 0
select public.submit_scan(:'tok', 'AOMI-M:+60123456789');
\set ON_ERROR_STOP 1
reset role;
\set ON_ERROR_STOP 0
select public.submit_scan('wrong-token-wrong-token', 'AOMI-M:+60123456789');
select public.submit_scan(:'tok', 'https://evil.example');
\set ON_ERROR_STOP 1
do $$ begin assert (select count(*) from public.scanner_scans) = 0, 'nothing stored'; end $$;

-- Phone scans a member card, then a voucher: only the newest waits
select public.submit_scan(:'tok', 'AOMI-M:+60123456789') as s1 \gset
select public.submit_scan(:'tok', 'AOMI-V:ABCD2345') as s2 \gset
select public.scan_state(:'tok', :'s1') = 'expired' and public.scan_state(:'tok', :'s2') = 'waiting' as states_ok \gset
\if :states_ok
\else
  select 1/0; -- older scan replaced
\endif

-- Kitchen staff can't take scans; the cashier takes the voucher once
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000e');
\set ON_ERROR_STOP 0
select public.take_scan(:'outlet');
\set ON_ERROR_STOP 1
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
select public.take_scan(:'outlet') as got \gset
select public.take_scan(:'outlet') is null as second_empty \gset
reset role;
select :'got' = 'AOMI-V:ABCD2345' and :'second_empty' and public.scan_state(:'tok', :'s2') = 'taken' as take_ok \gset
\if :take_ok
\else
  select 1/0; -- cashier took the voucher, once
\endif

-- Old scans are not picked up
select public.submit_scan(:'tok', 'AOMI-M:+60123456789') as s3 \gset
update public.scanner_scans set created_at = now() - interval '5 minutes' where id = :'s3';
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
select public.take_scan(:'outlet') is null as old_ignored \gset
reset role;
\if :old_ignored
\else
  select 1/0;
\endif

-- Owner switches the scanner off: the phone is refused
update public.outlets set features = features || '{"phoneScanner": false}' where id = :'outlet';
\set ON_ERROR_STOP 0
select public.submit_scan(:'tok', 'AOMI-M:+60123456789');
\set ON_ERROR_STOP 1
do $$ begin assert (select count(*) from public.scanner_scans) = 3, 'off: nothing new'; end $$;

-- Removing the phone unpairs it
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
delete from public.scanner_devices;
reset role;
do $$ begin assert (select count(*) from public.scanner_devices) = 0 and (select count(*) from public.scanner_scans) = 0, 'phone removed'; end $$;
