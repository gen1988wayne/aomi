-- AOMI Admin emergency: remove a team member's two-step login (lost phone)
-- when no other super admin can do it from the AOMI team page.
-- 1) Replace the email below with the person's AOMI login email.
-- 2) Supabase → SQL Editor → New query → paste → Run.
-- They set up a new authenticator the next time they open AOMI Admin.
delete from auth.mfa_factors
where user_id = (select id from auth.users where lower(email) = lower('PUT-THEIR-EMAIL-HERE'));
