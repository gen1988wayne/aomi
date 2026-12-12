-- PIN guessing: 5 wrong per 10 minutes and 20 wrong per day lock the login; the right PIN still works before that.
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'owner@test'),
  ('00000000-0000-0000-0000-00000000000b', 'ali@test');
create or replace function pg_temp.as_user(p uuid) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', coalesce(p::text, ''), false); end $$;
create or replace function pg_temp.ok(c boolean, m text) returns void language plpgsql as $$
begin if not coalesce(c, false) then raise exception 'assert failed: %', m; end if; end $$;
-- True when calling shift_in with this PIN is refused as locked.
create or replace function pg_temp.locked(p_outlet uuid, p_pin text) returns boolean language plpgsql as $$
begin
  perform public.shift_in(p_outlet, 0, p_pin);
  return false;
exception when others then
  return sqlerrm = 'Too many wrong PINs';
end $$;
grant execute on all functions in schema pg_temp to authenticated, anon;

set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select public.create_business('Heiya', 'Puchong') as biz \gset
select id as outlet from public.outlets limit 1 \gset
insert into public.business_members (business_id, user_id, role) values (:'biz', '00000000-0000-0000-0000-00000000000b', 'cashier');
select public.set_staff_login(:'biz', '00000000-0000-0000-0000-00000000000b', 'ali', '1111');

-- 4 wrong PINs: still allowed; the 5th wrong one is recorded, then the login is locked
select pg_temp.ok((public.shift_in(:'outlet', 0, '9001') ->> 'error') = 'pinWrong', 'wrong 1');
select pg_temp.ok((public.shift_in(:'outlet', 0, '9002') ->> 'error') = 'pinWrong', 'wrong 2');
select pg_temp.ok((public.shift_in(:'outlet', 0, '9003') ->> 'error') = 'pinWrong', 'wrong 3');
select pg_temp.ok((public.shift_in(:'outlet', 0, '9004') ->> 'error') = 'pinWrong', 'wrong 4');
select pg_temp.ok((public.shift_in(:'outlet', 0, '9005') ->> 'error') = 'pinWrong', 'wrong 5');
select pg_temp.ok(pg_temp.locked(:'outlet', '1111'), 'locked after 5 wrong: even the right PIN waits');
reset role;

-- 10 minutes later the short lock is over
update public.pin_attempts set at = now() - interval '11 minutes';
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select pg_temp.ok(not pg_temp.locked(:'outlet', '9006'), 'short lock over');
reset role;

-- 20 wrong PINs spread over the day: locked for the day, though none were in the last 10 minutes
insert into public.pin_attempts (business_id, user_id, ok, at)
select :'biz', '00000000-0000-0000-0000-00000000000a', false, now() - make_interval(hours => g) from generate_series(1, 14) g;
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select pg_temp.ok(pg_temp.locked(:'outlet', '1111'), 'locked after 20 wrong PINs in 24 hours');
reset role;
-- The manager-PIN check (voids, refunds) uses the same lock (called inside void_bill etc.; still the owner's login here)
do $$ begin
  perform public.approve_action((select id from public.businesses limit 1), '1234');
  raise exception 'approve_action should be locked';
exception when others then
  if sqlerrm <> 'Too many wrong PINs' then raise; end if;
end $$;
reset role;

-- Another login of the same business is not affected
update public.pin_attempts set user_id = '00000000-0000-0000-0000-00000000000b';
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select pg_temp.ok(not pg_temp.locked(:'outlet', '1111'), 'other login unaffected; right PIN works');
reset role;
