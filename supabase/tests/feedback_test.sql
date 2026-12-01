-- Feedback: server writes, one per bill (updates), staff read own outlet only, customers can't touch it.
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'owner@test'),
  ('00000000-0000-0000-0000-00000000000b', 'other@test');
create or replace function pg_temp.as_user(p uuid) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', coalesce(p::text, ''), false); end $$;
grant execute on all functions in schema pg_temp to authenticated, anon;

set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select public.create_business('Leafy', 'Bangsar') as biz \gset
select id as outlet from public.outlets where business_id = :'biz' \gset
-- Owner sets the Google link; bad links refused
update public.outlets set google_review_url = 'https://g.page/r/abc123/review' where id = :'outlet';
\set ON_ERROR_STOP 0
update public.outlets set google_review_url = 'javascript:alert(1)' where id = :'outlet';
\set ON_ERROR_STOP 1
reset role;
do $$ begin assert (select google_review_url from public.outlets) = 'https://g.page/r/abc123/review', 'google link kept'; end $$;

-- Customers can't write directly
set role anon;
\set ON_ERROR_STOP 0
select public.submit_feedback(:'outlet', null, '1', 5, '', '', 'link');
insert into public.feedback (business_id, outlet_id, rating, source) values (:'biz', :'outlet', 5, 'link');
\set ON_ERROR_STOP 1
reset role;

-- Server: a counter rating, a bill rating that is then improved with a comment, a bad rating value
select public.submit_feedback(:'outlet', null, null, 5, 'Great latte', '', 'link');
insert into public.bills (business_id, outlet_id, receipt_no, table_label, method_id, method_name, is_cash, currency, service_bp, sst_bp, subtotal, service_charge, sst, rounding, total, order_nos, items)
values (:'biz', :'outlet', '261201-001', '3', 'cash', 'Cash', true, 'MYR', 0, 0, 1000, 0, 0, 0, 1000, '{Q001}', '[]') returning id as bill \gset
select public.submit_feedback(:'outlet', :'bill', '3', 2, '', '', 'table');
select public.submit_feedback(:'outlet', :'bill', '3', 2, 'Food was cold', '012-3456789', 'table');
\set ON_ERROR_STOP 0
select public.submit_feedback(:'outlet', null, null, 9, '', '', 'link');
\set ON_ERROR_STOP 1
do $$ begin
  assert (select count(*) from public.feedback) = 2, 'one row per bill';
  assert (select comment || '|' || contact from public.feedback where table_label = '3') = 'Food was cold|012-3456789', 'comment added to the same bill';
end $$;

-- Owner reads; another business sees nothing
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
do $$ begin assert (select count(*) from public.feedback) = 2, 'owner sees feedback'; end $$;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
do $$ begin assert (select count(*) from public.feedback) = 0, 'other business sees nothing'; end $$;
reset role;
