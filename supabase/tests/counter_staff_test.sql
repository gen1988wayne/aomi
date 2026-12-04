-- Counter: shift in / cash in-out / shift out need a team member's PIN and record who.
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'owner@test'),
  ('00000000-0000-0000-0000-00000000000b', 'ali@test'),
  ('00000000-0000-0000-0000-00000000000c', 'mei@test'),
  ('00000000-0000-0000-0000-00000000000d', 'kitchen@test');
create or replace function pg_temp.as_user(p uuid) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', coalesce(p::text, ''), false); end $$;
create or replace function pg_temp.ok(c boolean, m text) returns void language plpgsql as $$
begin if not coalesce(c, false) then raise exception 'assert failed: %', m; end if; end $$;
grant execute on all functions in schema pg_temp to authenticated, anon;

set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select public.create_business('Heiya', 'Puchong') as biz \gset
select id as outlet from public.outlets limit 1 \gset
insert into public.business_members (business_id, user_id, role) values
  (:'biz', '00000000-0000-0000-0000-00000000000b', 'cashier'),
  (:'biz', '00000000-0000-0000-0000-00000000000c', 'cashier'),
  (:'biz', '00000000-0000-0000-0000-00000000000d', 'kitchen');
select public.set_staff_login(:'biz', '00000000-0000-0000-0000-00000000000b', 'ali', '1111');
select public.set_staff_login(:'biz', '00000000-0000-0000-0000-00000000000c', 'mei', '2222');
select public.set_staff_login(:'biz', '00000000-0000-0000-0000-00000000000d', 'chef', '3333');
-- The café screen runs on the owner's (business) login; staff type their PIN.
select pg_temp.ok((public.shift_in(:'outlet', 10000, '9999') ->> 'error') = 'pinWrong', 'wrong PIN: no shift');
select pg_temp.ok((public.shift_in(:'outlet', 10000, '3333') ->> 'error') = 'pinWrong', 'kitchen staff cannot shift in');
select (public.shift_in(:'outlet', 10000, '1111') ->> 'shiftId') as s1 \gset
select pg_temp.ok((select staff_id from public.shifts where id = :'s1') = '00000000-0000-0000-0000-00000000000b', 'shift belongs to Ali');
\set ON_ERROR_STOP 0
select public.shift_in(:'outlet', 0, '2222');               -- a shift is already open
select public.cash_move(:'s1', 'out', 500, '', '1111');      -- remark required
\set ON_ERROR_STOP 1
select pg_temp.ok(public.cash_move(:'s1', 'out', 500, 'Ice', '0000') = 'pinWrong', 'cash out needs the right PIN');
select pg_temp.ok(public.cash_move(:'s1', 'out', 500, 'Ice', '1111') is null, 'cash out with remark + PIN');
select pg_temp.ok(public.cash_move(:'s1', 'in', 2000, 'Float', '2222') is null, 'cash in by Mei');
select pg_temp.ok((select string_agg(kind || ':' || amount || ':' || reason, ',' order by created_at) from public.cash_movements where shift_id = :'s1') = 'out:500:Ice,in:2000:Float', 'movements saved');
select pg_temp.ok((select staff_id from public.cash_movements where kind = 'in') = '00000000-0000-0000-0000-00000000000c', 'cash in recorded under Mei');
-- Shift out (Ali), then Mei shifts in
select pg_temp.ok((public.shift_out(:'s1', 1, '', '9999') ->> 'error') = 'pinWrong', 'shift out needs a PIN');
select pg_temp.ok((public.shift_out(:'s1', 11500, 'ok', '1111') ->> 'expectedCash')::int = 11500, 'shift out: expected = 100 - 5 + 20');
select pg_temp.ok((select closed_staff_id is not null and counted_cash = 11500 from public.shifts where id = :'s1'), 'closed by Ali, counted');
select (public.shift_in(:'outlet', 11500, '2222') ->> 'shiftId') as s2 \gset
select pg_temp.ok((select staff_id from public.shifts where id = :'s2') = '00000000-0000-0000-0000-00000000000c', 'Mei takes over');
-- Lockout after 5 wrong PINs
\set ON_ERROR_STOP 0
select public.cash_move(:'s2', 'in', 100, 'x', '0001');
select public.cash_move(:'s2', 'in', 100, 'x', '0002');
select public.cash_move(:'s2', 'in', 100, 'x', '0003');
select public.cash_move(:'s2', 'in', 100, 'x', '2222');
\set ON_ERROR_STOP 1
reset role;
select pg_temp.ok((select count(*) from public.cash_movements where shift_id = :'s2') = 0, 'locked after 5 wrong PINs');
