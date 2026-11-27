-- Kitchen screens: tablets paired by a secret link (no staff login on the
-- device). Each screen can show only some categories and has its own alert.

create table public.kitchen_screens (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  outlet_id uuid not null references public.outlets (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 40),
  -- Alert sound id (see src/modules/kitchen/sounds.ts).
  sound text not null default 'bell' check (sound ~ '^[a-z]{1,20}$'),
  -- null = all categories; otherwise only lines from these categories.
  category_ids uuid[],
  token text not null unique default public.new_qr_token(),
  created_at timestamptz not null default now(),
  last_seen_at timestamptz
);
create index kitchen_screens_outlet_idx on public.kitchen_screens (outlet_id);

create trigger kitchen_screens_tenant before insert or update on public.kitchen_screens
  for each row execute function public.check_menu_tenant();

alter table public.kitchen_screens enable row level security;
create policy kitchen_screens_select on public.kitchen_screens for select to authenticated
  using (public.can_access_outlet(business_id, outlet_id));
create policy kitchen_screens_write on public.kitchen_screens for all to authenticated
  using (public.has_business_role(business_id, '{owner,manager}') and public.can_access_outlet(business_id, outlet_id))
  with check (public.has_business_role(business_id, '{owner,manager}') and public.can_access_outlet(business_id, outlet_id));
revoke all on public.kitchen_screens from anon;
grant select, delete on public.kitchen_screens to authenticated;
grant insert (business_id, outlet_id, name, sound, category_ids) on public.kitchen_screens to authenticated;
grant update (name, sound, category_ids) on public.kitchen_screens to authenticated;

-- Category of each order line (for kitchen routing); snapshot at order time.
alter table public.order_lines add column category_id uuid;

create or replace function public.set_line_category() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.item_id is not null and new.category_id is null then
    select category_id into new.category_id from public.menu_items where id = new.item_id;
  end if;
  return new;
end $$;
create trigger order_lines_category before insert on public.order_lines
  for each row execute function public.set_line_category();

-- ---------------------------------------------------------------------------
-- Move an order between New / Preparing / Ready / Served (staff, any role at
-- the outlet). Device screens use the server, which checks the screen token.
-- ---------------------------------------------------------------------------
create function public.set_order_status(p_order uuid, p_status public.order_status) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_business uuid;
  v_outlet uuid;
begin
  select business_id, outlet_id into v_business, v_outlet from public.orders where id = p_order and cancelled_at is null;
  if v_business is null or not public.can_access_outlet(v_business, v_outlet) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  update public.orders set status = p_status, status_changed_at = now() where id = p_order and status <> p_status;
end $$;
revoke execute on function public.set_order_status(uuid, public.order_status) from public, anon;
grant execute on function public.set_order_status(uuid, public.order_status) to authenticated;
