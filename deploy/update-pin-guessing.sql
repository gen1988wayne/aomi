-- AOMI update: Stop PIN guessing on café tablets (one PIN check at a time per login; 20 wrong PINs a day locks the login).
-- Paste into Supabase → SQL Editor → New query → Run (once). Run update-receipt-privacy.sql first if you haven't.

-- ===== 20261228000039_pin_guessing.sql =====
-- PIN guessing: café tablets confirm voids, refunds, shifts and cash moves
-- with a 4–6 digit PIN. A wrong PIN already locks the login for 10 minutes
-- after 5 tries. This update closes two gaps:
-- 1. Many PINs sent at the same moment could all be checked before any
--    wrong try was recorded. Now each login's PIN checks run one at a time.
-- 2. 5 tries every 10 minutes is still ~720 a day. Now a login is also
--    locked after 20 wrong PINs in 24 hours (the owner or a manager can still
--    approve on their own login without a PIN).
-- Same functions as before (portal_ids / counter_staff), plus the two checks.

create or replace function public.pin_guard(p_business uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  -- One PIN check at a time per login and business (released at the end of the request).
  perform pg_advisory_xact_lock(hashtextextended('aomi-pin:' || p_business::text || ':' || coalesce(auth.uid()::text, '-'), 0));
  if (select count(*) from public.pin_attempts
      where business_id = p_business and user_id = auth.uid() and not ok and at > now() - interval '10 minutes') >= 5
     or (select count(*) from public.pin_attempts
      where business_id = p_business and user_id = auth.uid() and not ok and at > now() - interval '24 hours') >= 20 then
    raise exception 'Too many wrong PINs' using errcode = 'P0001', hint = 'pinLocked';
  end if;
end $$;
revoke execute on function public.pin_guard(uuid) from public, anon, authenticated;

create index if not exists pin_attempts_wrong_idx on public.pin_attempts (business_id, user_id, at desc) where not ok;

-- A typed PIN is always checked; with no PIN, owners and managers approve on their own login.
create or replace function public.approve_action(p_business uuid, p_pin text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_approver uuid;
begin
  if p_pin is null or p_pin = '' then
    if public.has_business_role(p_business, '{owner,manager}') then return v_uid; end if;
    raise exception 'Manager PIN required' using errcode = 'P0001', hint = 'pinRequired';
  end if;
  perform public.pin_guard(p_business);
  if not exists (select 1 from public.business_members where business_id = p_business and role in ('owner', 'manager') and pin_hash is not null) then
    raise exception 'No manager PIN set' using errcode = 'P0001', hint = 'noManagerPin';
  end if;
  select user_id into v_approver from public.business_members
  where business_id = p_business and role in ('owner', 'manager') and pin_hash = public.pin_digest(pin_salt, p_pin)
  limit 1;
  insert into public.pin_attempts (business_id, user_id, ok) values (p_business, v_uid, v_approver is not null);
  return v_approver;
end $$;

-- The team member whose PIN this is (owner / manager / cashier / waiter with access to the outlet), or null.
create or replace function public.staff_for_pin(p_business uuid, p_outlet uuid, p_pin text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_staff uuid;
begin
  perform public.pin_guard(p_business);
  if coalesce(p_pin, '') ~ '^[0-9]{4,6}$' then
    select m.user_id into v_staff from public.business_members m
    where m.business_id = p_business and m.pin_hash is not null and m.pin_hash = public.pin_digest(m.pin_salt, p_pin)
      and m.role in ('owner', 'manager', 'cashier', 'waiter')
      and (m.outlet_ids is null or p_outlet = any (m.outlet_ids))
    limit 1;
  end if;
  insert into public.pin_attempts (business_id, user_id, ok) values (p_business, auth.uid(), v_staff is not null);
  return v_staff;
end $$;
revoke execute on function public.staff_for_pin(uuid, uuid, text) from public, anon, authenticated;
