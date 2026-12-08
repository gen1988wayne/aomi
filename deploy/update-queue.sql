-- AOMI update: Queue number display (counter TV).
-- Paste into Supabase → SQL Editor → New query → Run (once).

-- ===== 20261212000023_queue_displays.sql =====
-- Queue number display: a TV or tablet at the counter, paired by a secret
-- link (no staff login, like kitchen screens). It shows order numbers being
-- prepared and ready to collect. Read by the server only (service role).

create table public.queue_displays (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  outlet_id uuid not null references public.outlets (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 40),
  -- all: every order · counter: counter/takeaway and self-pickup only (no table orders)
  show text not null default 'all' check (show in ('all', 'counter')),
  token text not null unique default public.new_qr_token(),
  created_at timestamptz not null default now(),
  last_seen_at timestamptz
);
create index queue_displays_outlet_idx on public.queue_displays (outlet_id);

create trigger queue_displays_tenant before insert or update on public.queue_displays
  for each row execute function public.check_menu_tenant();

alter table public.queue_displays enable row level security;
create policy queue_displays_select on public.queue_displays for select to authenticated
  using (public.can_access_outlet(business_id, outlet_id));
create policy queue_displays_write on public.queue_displays for all to authenticated
  using (public.has_business_role(business_id, '{owner,manager}') and public.can_access_outlet(business_id, outlet_id))
  with check (public.has_business_role(business_id, '{owner,manager}') and public.can_access_outlet(business_id, outlet_id));
revoke all on public.queue_displays from anon;
grant select, delete on public.queue_displays to authenticated;
grant insert (business_id, outlet_id, name, show) on public.queue_displays to authenticated;
grant update (name, show) on public.queue_displays to authenticated;
