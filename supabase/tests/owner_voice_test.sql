-- Owner voice: own votes/messages only, for businesses you belong to; adoption counts for the crew.
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'owner@test'),
  ('00000000-0000-0000-0000-00000000000b', 'other@test');
create or replace function pg_temp.as_user(p uuid) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', coalesce(p::text, ''), false); end $$;
grant execute on all functions in schema pg_temp to authenticated, anon;

set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select public.create_business('Leafy', 'Bangsar') as biz \gset
insert into public.feature_votes (business_id, user_id, feature, vote) values (:'biz', '00000000-0000-0000-0000-00000000000a', 'members', 1);
update public.feature_votes set vote = -1 where feature = 'members';
insert into public.app_feedback (business_id, user_id, rating, message, page) values (:'biz', '00000000-0000-0000-0000-00000000000a', 5, 'Love the QR menu', 'dashboard');
-- Can't vote as someone else
\set ON_ERROR_STOP 0
insert into public.feature_votes (business_id, user_id, feature, vote) values (:'biz', '00000000-0000-0000-0000-00000000000b', 'feedback', 1);
\set ON_ERROR_STOP 1
-- Another user can't vote on a business they don't belong to, and sees nothing
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
\set ON_ERROR_STOP 0
insert into public.feature_votes (business_id, user_id, feature, vote) values (:'biz', '00000000-0000-0000-0000-00000000000b', 'members', 1);
select public.feature_adoption();
\set ON_ERROR_STOP 1
do $$ begin
  assert (select count(*) from public.feature_votes) = 0, 'other user sees no votes';
  assert (select count(*) from public.app_feedback) = 0, 'other user sees no messages';
end $$;
reset role;
update public.outlets set features = features || '{"callWaiter": false}';
do $$ begin
  assert (select vote from public.feature_votes) = -1, 'vote changed';
  assert (select count(*) from public.app_feedback) = 1, 'one message';
  assert (select outlets_on from public.feature_adoption() where feature = 'callWaiter') = 0, 'callWaiter off counted';
  assert (select outlets_on from public.feature_adoption() where feature = 'members') = 1, 'members on by default';
end $$;
