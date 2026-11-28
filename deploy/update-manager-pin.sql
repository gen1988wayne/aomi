-- AOMI update: Manager PIN. Paste into Supabase → SQL Editor → New query → Run (once).
-- Manager PIN: cashiers and waiters need an owner's or manager's PIN to
-- remove items, cancel orders and void receipts. Owners and managers act on
-- their own authority. PINs are stored as salted SHA-256 hashes; 5 wrong
-- tries lock PIN entry for that cashier for 10 minutes.

alter table public.business_members
  add column pin_salt text,
  add column pin_hash text;

-- For tills where staff share the owner's login: ask for the PIN even for owners/managers.
alter table public.outlets add column pin_always boolean not null default false;
grant update (pin_always) on public.outlets to authenticated;

-- Members can read the staff list but must never see PIN hashes.
revoke select on public.business_members from authenticated;
grant select (business_id, user_id, role, outlet_ids, created_at) on public.business_members to authenticated;

create table public.pin_attempts (
  id bigint generated always as identity primary key,
  business_id uuid not null references public.businesses (id) on delete cascade,
  user_id uuid not null,
  ok boolean not null,
  at timestamptz not null default now()
);
create index pin_attempts_recent_idx on public.pin_attempts (business_id, user_id, at desc);
alter table public.pin_attempts enable row level security;
revoke all on public.pin_attempts from anon, authenticated;

alter table public.order_line_removals add column approved_by uuid references auth.users (id);
alter table public.orders add column cancel_approved_by uuid references auth.users (id);
alter table public.bills add column void_approved_by uuid references auth.users (id);

create function public.pin_digest(p_salt text, p_pin text) returns text
language sql immutable set search_path = '' as $$
  select encode(sha256(convert_to(p_salt || ':' || p_pin, 'UTF8')), 'hex');
$$;

-- Owners and managers set their own PIN.
create function public.set_my_pin(p_business uuid, p_pin text) returns void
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
  update public.business_members set pin_salt = v_salt, pin_hash = public.pin_digest(v_salt, p_pin)
  where business_id = p_business and user_id = auth.uid();
end $$;

create function public.my_pin_status(p_business uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'mine', exists (select 1 from public.business_members where business_id = p_business and user_id = auth.uid() and pin_hash is not null),
    'anyManager', exists (select 1 from public.business_members where business_id = p_business and role in ('owner', 'manager') and pin_hash is not null)
  )
  where public.is_business_member(p_business);
$$;

-- Who approves this action: the caller if owner/manager, otherwise the
-- owner/manager whose PIN was entered, or null for a wrong PIN.
-- Missing PIN, lockout and "no manager PIN yet" raise with a hint the app translates.
create function public.approve_action(p_business uuid, p_outlet uuid, p_pin text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_approver uuid;
begin
  if public.has_business_role(p_business, '{owner,manager}')
     and not coalesce((select pin_always from public.outlets where id = p_outlet), false) then
    return v_uid;
  end if;
  if p_pin is null or p_pin = '' then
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
  -- Wrong PIN returns null instead of raising, so this attempt row is kept
  -- (a raise would roll it back and make the lockout useless).
  insert into public.pin_attempts (business_id, user_id, ok) values (p_business, v_uid, v_approver is not null);
  return v_approver;
end $$;

-- ---------------------------------------------------------------------------
-- Replace the actions with PIN-aware versions (drop the old signatures so
-- they can't be called without approval).
-- ---------------------------------------------------------------------------
drop function public.remove_order_line(uuid, integer, text, text);
drop function public.cancel_order(uuid, text, text);
drop function public.void_bill(uuid, text, text);

create function public.remove_order_line(p_line uuid, p_qty integer, p_reason text, p_note text default '', p_pin text default null) returns text
language plpgsql security definer set search_path = '' as $$
declare
  l record;
  v_approver uuid;
begin
  select ol.*, o.cancelled_at into l from public.order_lines ol join public.orders o on o.id = ol.order_id where ol.id = p_line for update of ol;
  if l.id is null then raise exception 'Unknown line' using errcode = 'P0001'; end if;
  perform public.require_cashier(l.business_id, l.outlet_id);
  if l.bill_id is not null or l.cancelled_at is not null then raise exception 'Line is already paid or cancelled' using errcode = 'P0001', hint = 'state'; end if;
  if p_qty is null or p_qty < 1 or p_qty > l.qty then raise exception 'Bad quantity' using errcode = 'P0001'; end if;
  if char_length(btrim(coalesce(p_reason, ''))) = 0 then raise exception 'Reason required' using errcode = 'P0001', hint = 'reason'; end if;
  v_approver := public.approve_action(l.business_id, l.outlet_id, p_pin);
  if v_approver is null then return 'pinWrong'; end if;
  insert into public.order_line_removals (business_id, outlet_id, order_id, name, unit_price, qty, reason, note, removed_by, approved_by)
  values (l.business_id, l.outlet_id, l.order_id, l.name, l.unit_price, p_qty, left(p_reason, 80), left(coalesce(p_note, ''), 200), auth.uid(), v_approver);
  if p_qty = l.qty then delete from public.order_lines where id = p_line;
  else update public.order_lines set qty = qty - p_qty where id = p_line; end if;
  perform public.recalc_order(l.order_id);
  if not exists (select 1 from public.order_lines where order_id = l.order_id) then
    update public.orders set cancelled_at = now(), cancel_reason = left(p_reason, 80), cancel_note = left(coalesce(p_note, ''), 200),
      cancelled_by = auth.uid(), cancel_approved_by = v_approver
    where id = l.order_id;
  end if;
  return null;
end $$;

create function public.cancel_order(p_order uuid, p_reason text, p_note text default '', p_pin text default null) returns text
language plpgsql security definer set search_path = '' as $$
declare
  o record;
  v_approver uuid;
begin
  select * into o from public.orders where id = p_order for update;
  if o.id is null then raise exception 'Unknown order' using errcode = 'P0001'; end if;
  perform public.require_cashier(o.business_id, o.outlet_id);
  if o.cancelled_at is not null then raise exception 'Already cancelled' using errcode = 'P0001', hint = 'state'; end if;
  if exists (select 1 from public.order_lines where order_id = p_order and bill_id is not null) then
    raise exception 'Part of this order is paid' using errcode = 'P0001', hint = 'paid';
  end if;
  if char_length(btrim(coalesce(p_reason, ''))) = 0 then raise exception 'Reason required' using errcode = 'P0001', hint = 'reason'; end if;
  v_approver := public.approve_action(o.business_id, o.outlet_id, p_pin);
  if v_approver is null then return 'pinWrong'; end if;
  update public.orders set cancelled_at = now(), cancel_reason = left(p_reason, 80), cancel_note = left(coalesce(p_note, ''), 200),
    cancelled_by = auth.uid(), cancel_approved_by = v_approver
  where id = p_order;
  return null;
end $$;

create function public.void_bill(p_bill uuid, p_reason text, p_note text default '', p_pin text default null) returns text
language plpgsql security definer set search_path = '' as $$
declare
  b record;
  l record;
  v_twin uuid;
  v_approver uuid;
begin
  select * into b from public.bills where id = p_bill for update;
  if b.id is null then raise exception 'Unknown bill' using errcode = 'P0001'; end if;
  perform public.require_cashier(b.business_id, b.outlet_id);
  if b.voided_at is not null then raise exception 'Already voided' using errcode = 'P0001', hint = 'state'; end if;
  if char_length(btrim(coalesce(p_reason, ''))) = 0 then raise exception 'Reason required' using errcode = 'P0001', hint = 'reason'; end if;
  v_approver := public.approve_action(b.business_id, b.outlet_id, p_pin);
  if v_approver is null then return 'pinWrong'; end if;
  update public.bills set voided_at = now(), void_reason = left(p_reason, 80), void_note = left(coalesce(p_note, ''), 200),
    voided_by = auth.uid(), void_approved_by = v_approver
  where id = p_bill;
  for l in select * from public.order_lines where bill_id = p_bill loop
    select id into v_twin from public.order_lines
    where order_id = l.order_id and bill_id is null and id <> l.id
      and item_id is not distinct from l.item_id and options = l.options and note = l.note and unit_price = l.unit_price
    limit 1;
    if v_twin is not null then
      update public.order_lines set qty = qty + l.qty where id = v_twin;
      delete from public.order_lines where id = l.id;
    else
      update public.order_lines set bill_id = null where id = l.id;
    end if;
  end loop;
  return null;
end $$;

do $$
declare f text;
begin
  foreach f in array array[
    'remove_order_line(uuid, integer, text, text, text)', 'cancel_order(uuid, text, text, text)', 'void_bill(uuid, text, text, text)',
    'set_my_pin(uuid, text)', 'my_pin_status(uuid)'] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
revoke execute on function public.approve_action(uuid, uuid, text) from public, anon, authenticated;
revoke execute on function public.pin_digest(text, text) from public, anon, authenticated;
