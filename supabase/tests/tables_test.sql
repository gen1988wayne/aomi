-- Tables, QR tokens, free-plan limit and add-on gating.
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'owner@test'),
  ('00000000-0000-0000-0000-00000000000b', 'other@test'),
  ('00000000-0000-0000-0000-00000000000c', 'cashier@test');

create or replace function pg_temp.as_user(p uuid) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', coalesce(p::text, ''), false); end $$;
grant execute on all functions in schema pg_temp to authenticated, anon;
-- This file tests the paid plans, so plans are enforced (AOMI Admin switch on).
update public.platform_settings set value = 'true' where key = 'enforce_plans';

set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select public.create_business('Leafy', 'Bangsar') as biz \gset
select id as outlet from public.outlets where business_id = :'biz' \gset
insert into public.business_members (business_id, user_id, role) values (:'biz', '00000000-0000-0000-0000-00000000000c', 'cashier');

do $$ begin
  assert (select count(*) from public.dining_tables) = 5, 'new business starts with 5 tables';
  assert (select string_agg(label, ',' order by sort) from public.dining_tables) = '1,2,3,4,5', 'labelled 1-5';
  assert (select bool_and(qr_token ~ '^[A-Za-z0-9_-]{22}$') from public.dining_tables), 'tokens are 22 url-safe chars';
  assert (select count(distinct qr_token) from public.dining_tables) = 5, 'tokens unique';
  assert public.table_limit((select id from public.outlets)) = 5, 'free limit 5';
end $$;

-- 6th table blocked on free plan
\set ON_ERROR_STOP 0
insert into public.dining_tables (business_id, outlet_id, label) values (:'biz', :'outlet', '6');
-- owner cannot set their own token, nor grant themselves an add-on
insert into public.dining_tables (business_id, outlet_id, label, qr_token) values (:'biz', :'outlet', 'X', 'guessable');
update public.dining_tables set qr_token = 'guessable' where label = '1';
insert into public.outlet_addons (outlet_id, business_id, addon, status) values (:'outlet', :'biz', 'unlimited_tables', 'active');
\set ON_ERROR_STOP 1

-- rename and delete are fine
update public.dining_tables set label = 'Patio 1' where label = '5';
delete from public.dining_tables where label = '4';
insert into public.dining_tables (business_id, outlet_id, label, sort) values (:'biz', :'outlet', '4', 4);

-- reset QR changes the token
select qr_token as old_token from public.dining_tables where label = '1' \gset
select public.reset_table_qr(id) as new_token from public.dining_tables where label = '1' \gset
reset role;
select (:'old_token' <> :'new_token') as changed \gset
do $$ begin
  assert (select count(*) from public.dining_tables) = 5, 'still 5 tables';
  assert (select count(*) from public.dining_tables where label = 'Patio 1') = 1, 'renamed';
  assert (select count(*) from public.dining_tables where qr_token = 'guessable') = 0, 'token not settable';
  assert (select count(*) from public.outlet_addons) = 0, 'cannot self-grant add-on';
end $$;
\if :changed
\else
  select 1/0; -- token did not change
\endif

-- Billing (service role / superuser) activates Unlimited QR tables → limit lifts
insert into public.outlet_addons (outlet_id, business_id, addon, status) values (:'outlet', :'biz', 'unlimited_tables', 'trialing');
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
insert into public.dining_tables (business_id, outlet_id, label, sort) select :'biz', :'outlet', n::text, n from generate_series(6, 12) n;
reset role;
do $$ begin
  assert (select count(*) from public.dining_tables) = 12, 'add-on allows more tables';
end $$;
-- Expired add-on: back to the free limit for new tables (existing ones stay)
update public.outlet_addons set status = 'expired';
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
\set ON_ERROR_STOP 0
insert into public.dining_tables (business_id, outlet_id, label) values (:'biz', :'outlet', '13');
\set ON_ERROR_STOP 1
-- All-in Pro also counts
reset role;
insert into public.outlet_addons (outlet_id, business_id, addon, status, current_period_end) values (:'outlet', :'biz', 'all_in_pro', 'active', now() + interval '30 days');
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
insert into public.dining_tables (business_id, outlet_id, label) values (:'biz', :'outlet', '13');
reset role;
do $$ begin
  assert (select count(*) from public.dining_tables) = 13, 'all-in pro lifts limit; expired add-on did not';
end $$;

-- Cashier: reads tables, cannot add/rename/reset
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
update public.dining_tables set label = 'hack' where label = '1';
\set ON_ERROR_STOP 0
select public.reset_table_qr(id) from public.dining_tables where label = '2';
\set ON_ERROR_STOP 1
do $$ begin assert (select count(*) from public.dining_tables) = 13, 'cashier reads tables'; end $$;

-- Other business sees none
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
do $$ begin
  assert (select count(*) from public.dining_tables) = 0, 'other business sees no tables';
  assert (select count(*) from public.outlet_addons) = 0, 'other business sees no add-ons';
end $$;
reset role;
do $$ begin
  assert (select count(*) from public.dining_tables where label = 'hack') = 0, 'cashier cannot rename';
end $$;
