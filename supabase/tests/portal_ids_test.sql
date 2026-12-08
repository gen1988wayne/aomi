-- Portal IDs: owner sets IDs/PINs (unique per business); typed PINs are always checked.
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'owner@test'),
  ('00000000-0000-0000-0000-00000000000b', 'cashier@test'),
  ('00000000-0000-0000-0000-00000000000c', 'manager@test');
create or replace function pg_temp.as_user(p uuid) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', coalesce(p::text, ''), false); end $$;
grant execute on all functions in schema pg_temp to authenticated, anon;

set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select public.create_business('Heiya', 'Puchong') as biz \gset
insert into public.business_members (business_id, user_id, role) values
  (:'biz', '00000000-0000-0000-0000-00000000000b', 'cashier'),
  (:'biz', '00000000-0000-0000-0000-00000000000c', 'manager');
select public.set_staff_login(:'biz', '00000000-0000-0000-0000-00000000000a', ' Heiya.Boss ', '135790');
select public.set_staff_login(:'biz', '00000000-0000-0000-0000-00000000000c', 'mei', '2468');
select public.set_staff_login(:'biz', '00000000-0000-0000-0000-00000000000b', 'ali', '1111');
\set ON_ERROR_STOP 0
select public.set_staff_login(:'biz', '00000000-0000-0000-0000-00000000000b', 'mei', null);       -- ID taken
select public.set_staff_login(:'biz', '00000000-0000-0000-0000-00000000000b', 'a', null);         -- too short
select public.set_staff_login(:'biz', '00000000-0000-0000-0000-00000000000b', 'ali', '2468');     -- PIN taken
\set ON_ERROR_STOP 1
select public.set_staff_login(:'biz', '00000000-0000-0000-0000-00000000000b', 'ali2', null);      -- rename, keep PIN
do $$ begin
  assert (select staff_code from public.business_members where user_id = '00000000-0000-0000-0000-00000000000a') = 'heiya.boss', 'owner ID saved lower-case';
  assert (select staff_code from public.business_members where user_id = '00000000-0000-0000-0000-00000000000b') = 'ali2', 'renamed';
end $$;
-- Owner's login with a WRONG typed PIN is not approved; right manager PIN is; no PIN = owner approves.
-- (approve_action is internal: called here as the server would, on the owner's login)
reset role;
create temp table r (v uuid);
insert into r select public.approve_action(:'biz', '0000');
insert into r select public.approve_action(:'biz', '2468');
insert into r select public.approve_action(:'biz', null);
do $$ begin
  assert (select count(*) from r where v is null) = 1, 'wrong PIN refused even on the owner login';
  assert (select count(*) from r where v = '00000000-0000-0000-0000-00000000000c') = 1, 'manager PIN approves';
  assert (select count(*) from r where v = '00000000-0000-0000-0000-00000000000a') = 1, 'no PIN: owner approves';
end $$;
-- Manager can't set IDs
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
\set ON_ERROR_STOP 0
select public.set_staff_login(:'biz', '00000000-0000-0000-0000-00000000000b', 'hack', '9999');
\set ON_ERROR_STOP 1
reset role;
do $$ begin
  assert (select staff_code from public.business_members where user_id = '00000000-0000-0000-0000-00000000000b') = 'ali2', 'manager could not change IDs';
  assert (select pin_hash = public.pin_digest(pin_salt, '1111') from public.business_members where user_id = '00000000-0000-0000-0000-00000000000b'), 'cashier PIN kept';
end $$;
