-- AOMI Admin: customer staff can't see admin tables or call admin functions; overview works.
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'owner@test'),
  ('00000000-0000-0000-0000-00000000000f', 'aomi@test');
create or replace function pg_temp.as_user(p uuid) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', coalesce(p::text, ''), false); end $$;
grant execute on all functions in schema pg_temp to authenticated, anon, service_role;

set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select public.create_business('Leafy', 'Bangsar') as biz \gset
select id as outlet from public.outlets where business_id = :'biz' \gset
reset role;
insert into public.platform_admins (user_id, role) values ('00000000-0000-0000-0000-00000000000f', 'super');
insert into public.admin_notes (business_id, admin_email, body) values (:'biz', 'aomi@test', 'Pilot cafe');

-- A signed-in customer (even an owner) sees none of it, and can't grant themselves add-ons
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
\set ON_ERROR_STOP 0
select * from public.platform_admins;
select * from public.admin_notes;
select * from public.admin_audit;
select public.admin_overview('Asia/Kuala_Lumpur');
select * from public.admin_business_stats(array[:'biz']::uuid[]);
insert into public.outlet_addons (outlet_id, business_id, addon, status, source) values (:'outlet', :'biz', 'all_in_pro', 'active', 'admin');
update public.businesses set suspended_at = null where id = :'biz';
\set ON_ERROR_STOP 1
reset role;
do $$ begin assert (select count(*) from public.outlet_addons) = 0, 'owner could not grant add-ons'; end $$;
set role anon;
\set ON_ERROR_STOP 0
select * from public.platform_admins;
\set ON_ERROR_STOP 1
reset role;

-- Server: grant All-in Pro as admin, read the overview and stats
insert into public.outlet_addons (outlet_id, business_id, addon, status, source, note, current_period_end)
values (:'outlet', :'biz', 'all_in_pro', 'trialing', 'admin', 'Pilot', now() + interval '30 days');
do $$
declare o jsonb := public.admin_overview('Asia/Kuala_Lumpur');
begin
  assert (o ->> 'businesses')::int = 1, 'one business';
  assert (o ->> 'proOutlets')::int = 1, 'one pro outlet';
  assert (o ->> 'trialsEnding7d')::int = 0, 'trial ends in 30 days';
  assert (select outlets from public.admin_business_stats(array[(select id from public.businesses)])) = 1, 'stats';
  assert public.has_addon((select id from public.outlets), 'unlimited_tables'), 'pro unlocks add-ons';
end $$;

-- Login lookup by email: server only, case-insensitive
insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000f1', 'lookup@test.my');
set role authenticated;
do $$ begin
  perform public.auth_user_id_by_email('lookup@test.my');
  raise exception 'authenticated must not call auth_user_id_by_email';
exception when insufficient_privilege then null;
end $$;
reset role;
set role anon;
do $$ begin
  perform public.auth_user_id_by_email('lookup@test.my');
  raise exception 'anon must not call auth_user_id_by_email';
exception when insufficient_privilege then null;
end $$;
reset role;
do $$ begin
  assert public.auth_user_id_by_email(' Lookup@Test.MY ') = '00000000-0000-0000-0000-0000000000f1', 'found by email, any case';
  assert public.auth_user_id_by_email('nobody@test.my') is null, 'unknown email gives null';
end $$;
