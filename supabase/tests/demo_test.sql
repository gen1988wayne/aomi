-- Demo cafe: built once a day, rebuilt the next day; no uploads into it.
insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000d0', 'demo@test');
\set menu '{"categories":[{"name":"Coffee","name_ms":"Kopi","name_zh":"咖啡","station":"bar","sort":0},{"name":"Food","name_ms":"Makanan","name_zh":"食物","station":"kitchen","sort":1}],"items":[{"category":"Coffee","name":"Latte","name_ms":"Latte","name_zh":"拿铁","description":"","price":990,"photo":"/demo/latte.jpg","options":[{"name":"Size","name_ms":"Saiz","name_zh":"大小","required":true,"maxPicks":1,"choices":[{"name":"Regular","name_ms":"Biasa","name_zh":"普通","price":0}]}],"sort":0},{"category":"Coffee","name":"Kopi O","name_ms":"Kopi O","name_zh":"咖啡乌","description":"","price":350,"photo":"/demo/kopi-o.jpg","options":[],"sort":1},{"category":"Food","name":"Kaya toast","name_ms":"Roti kaya","name_zh":"咖椰面包","description":"","price":650,"photo":"/demo/kaya-toast.jpg","options":[],"sort":0},{"category":"Food","name":"Eggs","name_ms":"Telur","name_zh":"蛋","description":"","price":450,"photo":"/demo/eggs.jpg","options":[],"sort":1},{"category":"Food","name":"Croissant","name_ms":"Croissant","name_zh":"可颂","description":"","price":890,"photo":"/demo/croissant.jpg","options":[],"sort":2}]}'

-- Only the server can rebuild the demo
set role authenticated;
\set ON_ERROR_STOP 0
select public.reset_demo('00000000-0000-0000-0000-0000000000d0', :'menu'::jsonb, 'scrypt$a$b');
\set ON_ERROR_STOP 1
reset role;

select public.reset_demo('00000000-0000-0000-0000-0000000000d0', :'menu'::jsonb, 'scrypt$a$b') as o1 \gset
select public.reset_demo('00000000-0000-0000-0000-0000000000d0', :'menu'::jsonb, 'scrypt$a$b') as o1again \gset
do $$ begin
  assert (select count(*) from public.businesses where is_demo) = 1, 'one demo business';
  assert (select count(*) from public.menu_items) = 5, 'menu loaded';
  assert (select count(*) from public.dining_tables) = 8, '8 tables (all-in add-on)';
  assert (select count(*) from public.kitchen_screens) = 2, 'kitchen and bar screens';
  assert (select count(*) from public.members) = 3, 'three members';
  assert (select count(*) from public.bills) >= 7 * 8, 'a week of sales';
  assert (select count(*) from public.orders where cancelled_at is null) = 3, 'three open orders';
  assert (select count(*) from public.member_vouchers) = 1, 'Ali has a voucher';
end $$;
select :'o1' = :'o1again' as same \gset
\if :same
\else
  select 1/0; -- rebuilt twice on the same day
\endif

-- A visitor can pay an open table straight away (receipt numbers don't clash with today's samples)
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000d0', false);
select public.pay_bill(:'o1', '2', null, 'card') as paid \gset
reset role;
do $$ begin
  assert (select count(*) from public.bills where receipt_no like to_char((now() at time zone 'Asia/Kuala_Lumpur')::date, 'YYMMDD') || '-%') >= 1, 'paid today';
end $$;

-- The demo owner can't upload into the demo folder
select business_id as biz from public.outlets where id = :'o1' \gset
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000d0', false);
select public.can_edit_media(:'biz' || '/' || :'o1' || '/photo.jpg') as can_upload \gset
reset role;
\if :can_upload
  select 1/0; -- uploads must be blocked in the demo
\endif

-- Next day: everything is rebuilt fresh (old data gone)
update public.businesses set created_at = now() - interval '1 day' where is_demo;
select public.reset_demo('00000000-0000-0000-0000-0000000000d0', :'menu'::jsonb, 'scrypt$a$b') as o2 \gset
do $$ begin
  assert (select count(*) from public.businesses where is_demo) = 1, 'still one demo business';
  assert (select count(*) from public.members) = 3, 'members reset';
  assert (select count(*) from public.menu_items) = 5, 'menu reset';
end $$;
select :'o1' <> :'o2' as fresh \gset
\if :fresh
\else
  select 1/0; -- not rebuilt the next day
\endif
