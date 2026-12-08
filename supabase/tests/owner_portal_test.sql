-- Backend Portal: phone on the profile, set by the server only, unique.
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'owner@test'),
  ('00000000-0000-0000-0000-00000000000b', 'o-x@owner.aomi.invalid');
create or replace function pg_temp.as_user(p uuid) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', coalesce(p::text, ''), false); end $$;
grant execute on all functions in schema pg_temp to authenticated, anon;

-- Server (service role) sets phones; the same number can't be used twice; bad format refused.
update public.profiles set phone = '+60123456789' where id = '00000000-0000-0000-0000-00000000000a';
\set ON_ERROR_STOP 0
update public.profiles set phone = '+60123456789' where id = '00000000-0000-0000-0000-00000000000b';
update public.profiles set phone = '0123456789' where id = '00000000-0000-0000-0000-00000000000b';
\set ON_ERROR_STOP 1

set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
-- Users change their own name, but never a phone (theirs or anyone's)
update public.profiles set display_name = 'Mei' where id = '00000000-0000-0000-0000-00000000000b';
\set ON_ERROR_STOP 0
update public.profiles set phone = '+60111111111' where id = '00000000-0000-0000-0000-00000000000b';
\set ON_ERROR_STOP 1
reset role;
do $$ begin
  assert (select phone from public.profiles where id = '00000000-0000-0000-0000-00000000000a') = '+60123456789', 'phone set by server';
  assert (select phone from public.profiles where id = '00000000-0000-0000-0000-00000000000b') is null, 'duplicate / bad / self-set phone refused';
  assert (select display_name from public.profiles where id = '00000000-0000-0000-0000-00000000000b') = 'Mei', 'name still editable';
end $$;
