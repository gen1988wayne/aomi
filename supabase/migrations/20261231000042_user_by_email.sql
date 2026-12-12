-- Find a login's id by email in one indexed lookup. The server used to page
-- through every user (200 at a time, giving up after a few thousand), so
-- adding an existing person as staff would start failing as AOMI grows.
-- Supabase stores emails in lower case. Server only (service role).
create function public.auth_user_id_by_email(p_email text) returns uuid
language sql stable security definer set search_path = '' as $$
  select id from auth.users where email = lower(btrim(p_email)) limit 1
$$;

revoke execute on function public.auth_user_id_by_email(text) from public, anon, authenticated;
grant execute on function public.auth_user_id_by_email(text) to service_role;
