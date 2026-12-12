-- Member PIN sign-in: count the attempt BEFORE the PIN is checked, in one
-- atomic UPDATE. Previously the server read pin_fails, checked the PIN and
-- wrote pin_fails + 1 back, so many sign-ins sent at the same moment all saw
-- the same count and the 5-try lockout could be skipped (PIN guessing).
--
-- Concurrent calls queue on the row lock and Postgres re-checks the WHERE
-- after the wait, so at most p_max attempts get through per lock window.
-- The 5th attempt sets the lock at once (a correct PIN then clears it).
-- Returns false when the member is locked: don't check the PIN at all.
create function public.member_pin_attempt(p_member uuid, p_max integer, p_lock_minutes integer) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  v_ok boolean;
begin
  update public.members set
    pin_fails = case when pin_fails + 1 >= p_max then 0 else pin_fails + 1 end,
    pin_locked_until = case when pin_fails + 1 >= p_max then now() + make_interval(mins => p_lock_minutes) else null end
  where id = p_member and (pin_locked_until is null or pin_locked_until <= now())
  returning true into v_ok;
  return coalesce(v_ok, false);
end $$;

revoke execute on function public.member_pin_attempt(uuid, integer, integer) from public, anon, authenticated;
grant execute on function public.member_pin_attempt(uuid, integer, integer) to service_role;
