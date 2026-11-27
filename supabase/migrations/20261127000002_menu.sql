-- Menu: categories and items per outlet (prices are in the outlet's currency).
-- Option groups live on the item as JSON, checked by valid_option_groups().

create table public.menu_categories (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  outlet_id uuid not null references public.outlets (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 60),
  name_ms text not null default '' check (char_length(name_ms) <= 60),
  name_zh text not null default '' check (char_length(name_zh) <= 60),
  sort integer not null default 0,
  created_at timestamptz not null default now(),
  unique (outlet_id, name)
);
create index menu_categories_outlet_idx on public.menu_categories (outlet_id, sort);

-- Shape: [{name, name_ms, name_zh, required, maxPicks, choices: [{name, name_ms, name_zh, price}]}]
create function public.valid_option_groups(g jsonb) returns boolean
language plpgsql immutable set search_path = '' as $$
declare
  grp jsonb;
  ch jsonb;
begin
  if jsonb_typeof(g) <> 'array' or jsonb_array_length(g) > 10 then return false; end if;
  for grp in select * from jsonb_array_elements(g) loop
    if jsonb_typeof(grp) <> 'object'
       or jsonb_typeof(grp -> 'name') <> 'string' or char_length(btrim(grp ->> 'name')) not between 1 and 80
       or jsonb_typeof(grp -> 'required') <> 'boolean'
       or jsonb_typeof(grp -> 'maxPicks') <> 'number'
       or (grp ->> 'maxPicks')::numeric <> floor((grp ->> 'maxPicks')::numeric)
       or (grp ->> 'maxPicks')::numeric not between 1 and 20
       or jsonb_typeof(grp -> 'choices') <> 'array'
       or jsonb_array_length(grp -> 'choices') not between 1 and 30 then
      return false;
    end if;
    for ch in select * from jsonb_array_elements(grp -> 'choices') loop
      if jsonb_typeof(ch) <> 'object'
         or jsonb_typeof(ch -> 'name') <> 'string' or char_length(btrim(ch ->> 'name')) not between 1 and 80
         or jsonb_typeof(ch -> 'price') <> 'number'
         or (ch ->> 'price')::numeric <> floor((ch ->> 'price')::numeric)
         or (ch ->> 'price')::numeric not between 0 and 10000000 then
        return false;
      end if;
    end loop;
  end loop;
  return true;
end $$;

create table public.menu_items (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  outlet_id uuid not null references public.outlets (id) on delete cascade,
  category_id uuid references public.menu_categories (id) on delete set null,
  name text not null check (char_length(btrim(name)) between 1 and 80),
  name_ms text not null default '' check (char_length(name_ms) <= 80),
  name_zh text not null default '' check (char_length(name_zh) <= 80),
  description text not null default '' check (char_length(description) <= 300),
  -- Minor units (sen / cents) of the outlet's currency.
  price integer not null check (price between 0 and 10000000),
  option_groups jsonb not null default '[]' check (public.valid_option_groups(option_groups)),
  photo_path text check (char_length(photo_path) <= 300),
  sold_out boolean not null default false,
  sort integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index menu_items_outlet_idx on public.menu_items (outlet_id, sort);

create trigger menu_items_touch before update on public.menu_items
  for each row execute function public.touch_updated_at();

-- business_id must match the outlet; category must be in the same outlet.
create function public.check_menu_tenant() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.outlets o where o.id = new.outlet_id and o.business_id = new.business_id) then
    raise exception 'Outlet does not belong to this business' using errcode = 'P0001';
  end if;
  if tg_table_name = 'menu_items' then
    -- (nested: categories rows have no category_id field)
    if new.category_id is not null and not exists (
      select 1 from public.menu_categories c where c.id = new.category_id and c.outlet_id = new.outlet_id
    ) then
      raise exception 'Category does not belong to this outlet' using errcode = 'P0001';
    end if;
  end if;
  return new;
end $$;

create trigger menu_categories_tenant before insert or update on public.menu_categories
  for each row execute function public.check_menu_tenant();
create trigger menu_items_tenant before insert or update on public.menu_items
  for each row execute function public.check_menu_tenant();

-- ---------------------------------------------------------------------------
-- RLS: outlet staff read; owners and managers edit. Sold-out can be switched
-- by cashiers too (they see it first when the kitchen runs out).
-- ---------------------------------------------------------------------------
alter table public.menu_categories enable row level security;
alter table public.menu_items enable row level security;

create policy menu_categories_select on public.menu_categories for select to authenticated
  using (public.can_access_outlet(business_id, outlet_id));
create policy menu_categories_write on public.menu_categories for all to authenticated
  using (public.has_business_role(business_id, '{owner,manager}') and public.can_access_outlet(business_id, outlet_id))
  with check (public.has_business_role(business_id, '{owner,manager}') and public.can_access_outlet(business_id, outlet_id));

create policy menu_items_select on public.menu_items for select to authenticated
  using (public.can_access_outlet(business_id, outlet_id));
create policy menu_items_write on public.menu_items for all to authenticated
  using (public.has_business_role(business_id, '{owner,manager}') and public.can_access_outlet(business_id, outlet_id))
  with check (public.has_business_role(business_id, '{owner,manager}') and public.can_access_outlet(business_id, outlet_id));

revoke all on public.menu_categories, public.menu_items from anon;
grant select, insert, update, delete on public.menu_categories, public.menu_items to authenticated;

create function public.set_sold_out(p_item uuid, p_sold_out boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_business uuid;
  v_outlet uuid;
begin
  select business_id, outlet_id into v_business, v_outlet from public.menu_items where id = p_item;
  if v_business is null
     or not public.has_business_role(v_business, '{owner,manager,cashier}')
     or not public.can_access_outlet(v_business, v_outlet) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  update public.menu_items set sold_out = p_sold_out where id = p_item;
end $$;
revoke execute on function public.set_sold_out(uuid, boolean) from public, anon;
grant execute on function public.set_sold_out(uuid, boolean) to authenticated;

-- ---------------------------------------------------------------------------
-- Bulk import: all rows or nothing. Categories are matched by name
-- (case-insensitive) or created. Runs as the caller, so RLS applies.
-- p_items: [{category, name, name_ms, name_zh, description, price, soldOut, optionGroups}]
-- ---------------------------------------------------------------------------
create function public.import_menu_items(p_outlet uuid, p_items jsonb) returns integer
language plpgsql security invoker set search_path = '' as $$
declare
  v_business uuid;
  v_item jsonb;
  v_cat uuid;
  v_sort integer;
  v_cat_sort integer;
  v_count integer := 0;
begin
  select business_id into v_business from public.outlets where id = p_outlet;
  if v_business is null or not public.has_business_role(v_business, '{owner,manager}') then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) > 1000 then
    raise exception 'Too many items' using errcode = '22023';
  end if;
  select coalesce(max(sort), 0) into v_sort from public.menu_items where outlet_id = p_outlet;
  select coalesce(max(sort), 0) into v_cat_sort from public.menu_categories where outlet_id = p_outlet;
  for v_item in select * from jsonb_array_elements(p_items) loop
    select id into v_cat from public.menu_categories
      where outlet_id = p_outlet and lower(name) = lower(btrim(coalesce(v_item ->> 'category', 'Main')));
    if v_cat is null then
      v_cat_sort := v_cat_sort + 1;
      insert into public.menu_categories (business_id, outlet_id, name, sort)
      values (v_business, p_outlet, btrim(coalesce(nullif(v_item ->> 'category', ''), 'Main')), v_cat_sort)
      returning id into v_cat;
    end if;
    v_sort := v_sort + 1;
    insert into public.menu_items (business_id, outlet_id, category_id, name, name_ms, name_zh, description, price, sold_out, option_groups, sort)
    values (
      v_business, p_outlet, v_cat,
      btrim(v_item ->> 'name'),
      coalesce(v_item ->> 'name_ms', ''),
      coalesce(v_item ->> 'name_zh', ''),
      coalesce(v_item ->> 'description', ''),
      (v_item ->> 'price')::integer,
      coalesce((v_item ->> 'soldOut')::boolean, false),
      coalesce(v_item -> 'optionGroups', '[]'),
      v_sort
    );
    v_count := v_count + 1;
  end loop;
  return v_count;
end $$;
revoke execute on function public.import_menu_items(uuid, jsonb) from public, anon;
grant execute on function public.import_menu_items(uuid, jsonb) to authenticated;
