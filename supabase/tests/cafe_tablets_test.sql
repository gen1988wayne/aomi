-- Café tablets: owners only; staff PINs set by the owner, unique per business.
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'owner@test'),
  ('00000000-0000-0000-0000-00000000000b', 'cashier@test'),
  ('00000000-0000-0000-0000-00000000000c', 'manager@test'),
  ('00000000-0000-0000-0000-00000000000d', 'stranger@test');
create or replace function pg_temp.as_user(p uuid) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', coalesce(p::text, ''), false); end $$;
grant execute on all functions in schema pg_temp to authenticated, anon;

set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select public.create_business('Leafy', 'Bangsar') as biz \gset
select id as outlet from public.outlets limit 1 \gset
insert into public.business_members (business_id, user_id, role) values
  (:'biz', '00000000-0000-0000-0000-00000000000b', 'cashier'),
  (:'biz', '00000000-0000-0000-0000-00000000000c', 'manager');
insert into public.cafe_devices (business_id, outlet_id, name) values (:'biz', :'outlet', 'Counter iPad');
select public.set_staff_pin(:'biz', '00000000-0000-0000-0000-00000000000b', '1111');
select public.set_staff_pin(:'biz', '00000000-0000-0000-0000-00000000000a', '9999');
\set ON_ERROR_STOP 0
-- same PIN as the cashier: refused; bad format refused
select public.set_staff_pin(:'biz', '00000000-0000-0000-0000-00000000000c', '1111');
select public.set_staff_pin(:'biz', '00000000-0000-0000-0000-00000000000c', '12');
\set ON_ERROR_STOP 1
select public.set_staff_pin(:'biz', '00000000-0000-0000-0000-00000000000c', '2222');
do $$ begin
  assert (select count(*) from public.staff_pins((select id from public.businesses)) where has_pin) = 3, 'three PINs set';
  assert (select count(*) from public.cafe_devices) = 1, 'owner sees the tablet';
end $$;

-- Manager: can't see tablets, can't set others' PINs, own PIN must be unique
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
\set ON_ERROR_STOP 0
select public.set_staff_pin(:'biz', '00000000-0000-0000-0000-00000000000b', '3333');
insert into public.cafe_devices (business_id, outlet_id, name) values (:'biz', :'outlet', 'Sneaky');
select public.set_my_pin(:'biz', '9999');
select public.pin_in_use(:'biz', '00000000-0000-0000-0000-00000000000c', '1111');
\set ON_ERROR_STOP 1
select public.set_my_pin(:'biz', '4444');
do $$ begin
  assert (select count(*) from public.cafe_devices) = 0, 'manager sees no tablets';
  assert (select count(*) from public.staff_pins((select business_id from public.business_members limit 1))) = 0, 'manager sees no PIN list';
end $$;
-- Stranger sees nothing
select pg_temp.as_user('00000000-0000-0000-0000-00000000000d');
do $$ begin assert (select count(*) from public.cafe_devices) = 0, 'stranger sees no tablets'; end $$;
reset role;
do $$ begin
  assert (select count(*) from public.cafe_devices) = 1, 'one tablet';
  assert (select pin_hash = public.pin_digest(pin_salt, '1111') from public.business_members where user_id = '00000000-0000-0000-0000-00000000000b'), 'cashier PIN unchanged';
  assert (select pin_hash = public.pin_digest(pin_salt, '4444') from public.business_members where user_id = '00000000-0000-0000-0000-00000000000c'), 'manager own PIN set';
end $$;
-- Owner clears a PIN
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select public.set_staff_pin(:'biz', '00000000-0000-0000-0000-00000000000b', null);
reset role;
do $$ begin assert (select pin_hash is null from public.business_members where user_id = '00000000-0000-0000-0000-00000000000b'), 'PIN cleared'; end $$;
