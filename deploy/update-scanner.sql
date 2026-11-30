-- AOMI update: Phone scanner (cafe phone scans member cards / vouchers for the cashier).
-- Paste into Supabase → SQL Editor → New query → Run (once).

-- ===== 20261208000019_scanner_phones.sql =====
-- Scanner phones: the cafe's own phone, paired by a secret link (no staff
-- login on the phone, like kitchen screens). Staff scan a customer's member
-- card or voucher QR with it; the open payment screen on the cashier tablet
-- picks the scan up within a couple of seconds. Owners can switch the
-- feature off (outlets.features.phoneScanner = false).

create table public.scanner_devices (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  outlet_id uuid not null references public.outlets (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 40),
  token text not null unique default public.new_qr_token(),
  created_at timestamptz not null default now(),
  last_seen_at timestamptz
);
create index scanner_devices_outlet_idx on public.scanner_devices (outlet_id);

create trigger scanner_devices_tenant before insert or update on public.scanner_devices
  for each row execute function public.check_menu_tenant();

alter table public.scanner_devices enable row level security;
create policy scanner_devices_select on public.scanner_devices for select to authenticated
  using (public.can_access_outlet(business_id, outlet_id));
create policy scanner_devices_write on public.scanner_devices for all to authenticated
  using (public.has_business_role(business_id, '{owner,manager}') and public.can_access_outlet(business_id, outlet_id))
  with check (public.has_business_role(business_id, '{owner,manager}') and public.can_access_outlet(business_id, outlet_id));
revoke all on public.scanner_devices from anon;
grant select, delete on public.scanner_devices to authenticated;
grant insert (business_id, outlet_id, name) on public.scanner_devices to authenticated;
grant update (name) on public.scanner_devices to authenticated;

create table public.scanner_scans (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  outlet_id uuid not null references public.outlets (id) on delete cascade,
  device_id uuid not null references public.scanner_devices (id) on delete cascade,
  -- "AOMI-M:+60123456789" (member card) or "AOMI-V:ABCD2345" (voucher)
  code text not null check (code ~ '^AOMI-[MV]:[A-Za-z0-9+]{4,20}$'),
  created_at timestamptz not null default now(),
  taken_at timestamptz,
  taken_by uuid references auth.users (id)
);
create index scanner_scans_outlet_idx on public.scanner_scans (outlet_id, created_at desc);
alter table public.scanner_scans enable row level security;
revoke all on public.scanner_scans from anon, authenticated;

-- How long a scan waits for a payment screen to pick it up.
create function public.scan_wait() returns interval language sql immutable as $$ select interval '2 minutes' $$;

-- Phone (server, service role): send a scanned code. Returns the scan id.
create function public.submit_scan(p_token text, p_code text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  d record;
  v_id uuid;
begin
  select s.*, o.features into d from public.scanner_devices s join public.outlets o on o.id = s.outlet_id where s.token = p_token;
  if d.id is null then raise exception 'Unknown phone' using errcode = 'P0001', hint = 'unpaired'; end if;
  if coalesce(d.features ->> 'phoneScanner', 'true') = 'false' then raise exception 'Scanner is off' using errcode = 'P0001', hint = 'off'; end if;
  if p_code !~ '^AOMI-[MV]:[A-Za-z0-9+]{4,20}$' then raise exception 'Not a member or voucher QR' using errcode = 'P0001', hint = 'notMember'; end if;
  if (select count(*) from public.scanner_scans where device_id = d.id and created_at > now() - interval '1 minute') >= 30 then
    raise exception 'Too many scans' using errcode = 'P0001', hint = 'rate';
  end if;
  update public.scanner_devices set last_seen_at = now() where id = d.id;
  -- A new scan replaces this phone's earlier scan that nobody picked up.
  update public.scanner_scans set taken_at = now() where device_id = d.id and taken_at is null;
  insert into public.scanner_scans (business_id, outlet_id, device_id, code) values (d.business_id, d.outlet_id, d.id, p_code)
  returning id into v_id;
  return v_id;
end $$;

-- Phone (server): has the cashier picked this scan up? 'taken', 'waiting' or 'expired'.
create function public.scan_state(p_token text, p_scan uuid) returns text
language sql stable security definer set search_path = '' as $$
  select case when sc.taken_at is not null and sc.taken_by is not null then 'taken'
              when sc.taken_at is null and sc.created_at > now() - public.scan_wait() then 'waiting'
              else 'expired' end
  from public.scanner_scans sc join public.scanner_devices d on d.id = sc.device_id
  where sc.id = p_scan and d.token = p_token;
$$;

-- Cashier (payment screen open): take the newest waiting scan at this outlet, if any.
create function public.take_scan(p_outlet uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_business uuid;
  v_code text;
begin
  select business_id into v_business from public.outlets where id = p_outlet;
  if v_business is null then raise exception 'Unknown outlet' using errcode = 'P0001'; end if;
  perform public.require_cashier(v_business, p_outlet);
  update public.scanner_scans set taken_at = now(), taken_by = auth.uid()
  where id = (
    select id from public.scanner_scans
    where outlet_id = p_outlet and taken_at is null and created_at > now() - public.scan_wait()
    order by created_at desc limit 1
    for update skip locked
  )
  returning code into v_code;
  return v_code;
end $$;

do $$
declare f text;
begin
  foreach f in array array['submit_scan(text, text)', 'scan_state(text, uuid)'] loop
    execute format('revoke execute on function public.%s from public, anon, authenticated', f);
    execute format('grant execute on function public.%s to service_role', f);
  end loop;
  execute 'revoke execute on function public.take_scan(uuid) from public, anon';
  execute 'grant execute on function public.take_scan(uuid) to authenticated';
end $$;
