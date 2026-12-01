-- Queue displays: owners/managers pair them; other staff and businesses can't; tokens are secret.
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'owner@test'),
  ('00000000-0000-0000-0000-00000000000b', 'other@test'),
  ('00000000-0000-0000-0000-00000000000c', 'cashier@test');
create or replace function pg_temp.as_user(p uuid) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', coalesce(p::text, ''), false); end $$;
grant execute on all functions in schema pg_temp to authenticated, anon;

set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select public.create_business('Leafy', 'Bangsar') as biz \gset
select id as outlet from public.outlets where business_id = :'biz' \gset
insert into public.business_members (business_id, user_id, role) values (:'biz', '00000000-0000-0000-0000-00000000000c', 'cashier');
insert into public.queue_displays (business_id, outlet_id, name, show) values (:'biz', :'outlet', 'Counter TV', 'counter');
-- Can't set the token or pick a bad mode
\set ON_ERROR_STOP 0
insert into public.queue_displays (business_id, outlet_id, name, token) values (:'biz', :'outlet', 'X', 'chosen-token-chosen');
insert into public.queue_displays (business_id, outlet_id, name, show) values (:'biz', :'outlet', 'Y', 'everything');
\set ON_ERROR_STOP 1
-- Cashier can see but not add; other business sees nothing
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
\set ON_ERROR_STOP 0
insert into public.queue_displays (business_id, outlet_id, name) values (:'biz', :'outlet', 'Sneaky');
\set ON_ERROR_STOP 1
do $$ begin assert (select count(*) from public.queue_displays) = 1, 'cashier sees the display'; end $$;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
do $$ begin assert (select count(*) from public.queue_displays) = 0, 'other business sees nothing'; end $$;
reset role;
set role anon;
\set ON_ERROR_STOP 0
select token from public.queue_displays;
\set ON_ERROR_STOP 1
reset role;
do $$ begin
  assert (select count(*) from public.queue_displays) = 1, 'only one display';
  assert (select char_length(token) >= 20 from public.queue_displays), 'random token';
end $$;
