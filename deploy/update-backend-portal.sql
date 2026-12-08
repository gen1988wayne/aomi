-- AOMI update: Backend Portal (phone number login) + café tablets with staff PINs.
-- Paste into Supabase → SQL Editor → New query → Run (once).

-- AOMI Backend Portal: owners log in with their phone number and a password.
-- The phone number lives on the profile (one account per number). Owners who
-- sign up with only a phone get a hidden "<id>@owner.aomi.invalid" login email.
-- The phone is set by the server (service role) only, after checking it's free.

alter table public.profiles
  add column phone text unique check (phone ~ '^\+[1-9][0-9]{7,14}$');

-- Users may still change their own name and language, but never the phone.
revoke update on public.profiles from authenticated;
grant update (display_name, locale) on public.profiles to authenticated;

-- Café tablets: the owner pairs a tablet once from the Backend Portal; staff
-- then sign in on it by tapping their name and typing their PIN. The PIN
-- check and sign-in run on the server (service role); a PIN session never
-- opens the Backend Portal. Staff PINs are set by the owner and are unique
-- within a business (so no one can learn the manager PIN by sharing it).

create table public.cafe_devices (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  outlet_id uuid not null references public.outlets (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 40),
  -- Pairing link secret (the tablet keeps it in a cookie).
  token text not null unique default (replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '')),
  created_at timestamptz not null default now(),
  last_seen_at timestamptz
);
create index cafe_devices_outlet_idx on public.cafe_devices (outlet_id);
alter table public.cafe_devices enable row level security;
revoke all on public.cafe_devices from anon;
grant select, insert, delete on public.cafe_devices to authenticated;
create policy cafe_devices_owner on public.cafe_devices for all to authenticated
  using (public.has_business_role(business_id, '{owner}') and public.can_access_outlet(business_id, outlet_id))
  with check (public.has_business_role(business_id, '{owner}') and public.can_access_outlet(business_id, outlet_id));

-- Is this PIN already someone else's in the business?
create function public.pin_in_use(p_business uuid, p_user uuid, p_pin text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.business_members
    where business_id = p_business and user_id <> p_user and pin_hash is not null and pin_hash = public.pin_digest(pin_salt, p_pin)
  );
$$;
revoke execute on function public.pin_in_use(uuid, uuid, text) from public, anon, authenticated;

-- The owner sets (or clears, with null) any team member's PIN, their own included.
create function public.set_staff_pin(p_business uuid, p_user uuid, p_pin text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_salt text := replace(gen_random_uuid()::text, '-', '');
begin
  if not public.has_business_role(p_business, '{owner}') then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if p_pin is not null and p_pin !~ '^[0-9]{4,6}$' then
    raise exception 'PIN must be 4 to 6 digits' using errcode = 'P0001', hint = 'pinFormat';
  end if;
  if p_pin is not null and public.pin_in_use(p_business, p_user, p_pin) then
    raise exception 'PIN already used' using errcode = 'P0001', hint = 'pinTaken';
  end if;
  update public.business_members
  set pin_salt = case when p_pin is null then null else v_salt end,
      pin_hash = case when p_pin is null then null else public.pin_digest(v_salt, p_pin) end
  where business_id = p_business and user_id = p_user;
  if not found then raise exception 'Unknown staff' using errcode = 'P0001'; end if;
end $$;
grant execute on function public.set_staff_pin(uuid, uuid, text) to authenticated;

-- Owners and managers setting their own PIN: same rule.
create or replace function public.set_my_pin(p_business uuid, p_pin text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_salt text := replace(gen_random_uuid()::text, '-', '');
begin
  if not public.has_business_role(p_business, '{owner,manager}') then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if p_pin is null or p_pin !~ '^[0-9]{4,6}$' then
    raise exception 'PIN must be 4 to 6 digits' using errcode = 'P0001', hint = 'pinFormat';
  end if;
  if public.pin_in_use(p_business, auth.uid(), p_pin) then
    raise exception 'PIN already used' using errcode = 'P0001', hint = 'pinTaken';
  end if;
  update public.business_members set pin_salt = v_salt, pin_hash = public.pin_digest(v_salt, p_pin)
  where business_id = p_business and user_id = auth.uid();
end $$;

-- Which team members have a PIN (owners only; never the hashes).
create function public.staff_pins(p_business uuid) returns table (user_id uuid, has_pin boolean)
language sql stable security definer set search_path = '' as $$
  select m.user_id, m.pin_hash is not null from public.business_members m
  where m.business_id = p_business and public.has_business_role(p_business, '{owner}');
$$;
grant execute on function public.staff_pins(uuid) to authenticated;
