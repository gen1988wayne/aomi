-- AOMI update: new login flow (business email + Backend Portal ID and PIN).
-- Paste into Supabase → SQL Editor → New query → Run (once).

-- Login rework (2 Dec 2026): the café logs in with the business email; the
-- Backend Portal opens with a personal ID + PIN (owner, or a manager). The
-- owner creates their Owner ID at first portal visit and gives staff IDs.
-- Café screens run on the business login, so a PIN typed for a void/removal
-- is always checked (the owner's login alone no longer approves it).

alter table public.business_members
  add column staff_code text check (staff_code ~ '^[a-z0-9][a-z0-9._-]{1,19}$');
create unique index business_members_staff_code_idx on public.business_members (business_id, staff_code) where staff_code is not null;
grant select (staff_code) on public.business_members to authenticated;

-- The owner sets a team member's ID and (optionally) PIN; their own too.
create function public.set_staff_login(p_business uuid, p_user uuid, p_code text, p_pin text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_code text := lower(btrim(coalesce(p_code, '')));
  v_salt text := replace(gen_random_uuid()::text, '-', '');
begin
  if not public.has_business_role(p_business, '{owner}') then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if v_code !~ '^[a-z0-9][a-z0-9._-]{1,19}$' then
    raise exception 'Bad ID' using errcode = 'P0001', hint = 'codeFormat';
  end if;
  if exists (select 1 from public.business_members where business_id = p_business and staff_code = v_code and user_id <> p_user) then
    raise exception 'ID taken' using errcode = 'P0001', hint = 'codeTaken';
  end if;
  if p_pin is not null then
    if p_pin !~ '^[0-9]{4,6}$' then raise exception 'Bad PIN' using errcode = 'P0001', hint = 'pinFormat'; end if;
    if public.pin_in_use(p_business, p_user, p_pin) then raise exception 'PIN taken' using errcode = 'P0001', hint = 'pinTaken'; end if;
  end if;
  update public.business_members
  set staff_code = v_code,
      pin_salt = case when p_pin is null then pin_salt else v_salt end,
      pin_hash = case when p_pin is null then pin_hash else public.pin_digest(v_salt, p_pin) end
  where business_id = p_business and user_id = p_user;
  if not found then raise exception 'Unknown staff' using errcode = 'P0001'; end if;
end $$;
grant execute on function public.set_staff_login(uuid, uuid, text, text) to authenticated;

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
  if (select count(*) from public.pin_attempts
      where business_id = p_business and user_id = v_uid and not ok and at > now() - interval '10 minutes') >= 5 then
    raise exception 'Too many wrong PINs' using errcode = 'P0001', hint = 'pinLocked';
  end if;
  if not exists (select 1 from public.business_members where business_id = p_business and role in ('owner', 'manager') and pin_hash is not null) then
    raise exception 'No manager PIN set' using errcode = 'P0001', hint = 'noManagerPin';
  end if;
  select user_id into v_approver from public.business_members
  where business_id = p_business and role in ('owner', 'manager') and pin_hash = public.pin_digest(pin_salt, p_pin)
  limit 1;
  insert into public.pin_attempts (business_id, user_id, ok) values (p_business, v_uid, v_approver is not null);
  return v_approver;
end $$;
