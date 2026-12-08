-- AOMI Backend Portal: owners log in with their phone number and a password.
-- The phone number lives on the profile (one account per number). Owners who
-- sign up with only a phone get a hidden "<id>@owner.aomi.invalid" login email.
-- The phone is set by the server (service role) only, after checking it's free.

alter table public.profiles
  add column phone text unique check (phone ~ '^\+[1-9][0-9]{7,14}$');

-- Users may still change their own name and language, but never the phone.
revoke update on public.profiles from authenticated;
grant update (display_name, locale) on public.profiles to authenticated;
