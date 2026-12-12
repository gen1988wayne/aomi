-- AOMI update: Thai, Indonesian and Vietnamese (safe to run again).
-- Paste into Supabase → SQL Editor → New query → Run.

-- Thai, Indonesian and Vietnamese names next to English / Malay / Chinese.
-- Empty = fall back (Indonesian → Malay → English; Thai / Vietnamese → English).
-- Option groups (JSON on the item) simply carry name_th / name_id / name_vi keys.
alter table public.menu_categories
  add column if not exists name_th text not null default '' check (char_length(name_th) <= 60),
  add column if not exists name_id text not null default '' check (char_length(name_id) <= 60),
  add column if not exists name_vi text not null default '' check (char_length(name_vi) <= 60);

alter table public.menu_items
  add column if not exists name_th text not null default '' check (char_length(name_th) <= 80),
  add column if not exists name_id text not null default '' check (char_length(name_id) <= 80),
  add column if not exists name_vi text not null default '' check (char_length(name_vi) <= 80);

alter table public.promotions
  add column if not exists name_th text not null default '' check (char_length(name_th) <= 40),
  add column if not exists name_id text not null default '' check (char_length(name_id) <= 40),
  add column if not exists name_vi text not null default '' check (char_length(name_vi) <= 40);

alter table public.popups
  add column if not exists title_th text not null default '' check (char_length(title_th) <= 60),
  add column if not exists title_id text not null default '' check (char_length(title_id) <= 60),
  add column if not exists title_vi text not null default '' check (char_length(title_vi) <= 60),
  add column if not exists body_th text not null default '' check (char_length(body_th) <= 300),
  add column if not exists body_id text not null default '' check (char_length(body_id) <= 300),
  add column if not exists body_vi text not null default '' check (char_length(body_vi) <= 300),
  add column if not exists button_text_th text not null default '' check (char_length(button_text_th) <= 30),
  add column if not exists button_text_id text not null default '' check (char_length(button_text_id) <= 30),
  add column if not exists button_text_vi text not null default '' check (char_length(button_text_vi) <= 30);

-- Owners and staff may pick the new languages as their screen language.
alter table public.profiles drop constraint if exists profiles_locale_check;
alter table public.profiles add constraint profiles_locale_check check (locale in ('en', 'ms', 'zh', 'th', 'id', 'vi'));
alter table public.businesses drop constraint if exists businesses_default_locale_check;
alter table public.businesses add constraint businesses_default_locale_check check (default_locale in ('en', 'ms', 'zh', 'th', 'id', 'vi'));

-- Bulk upload: also the Thai / Indonesian / Vietnamese name columns.
create or replace function public.import_menu_items(p_outlet uuid, p_items jsonb) returns integer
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
    insert into public.menu_items (business_id, outlet_id, category_id, name, name_ms, name_zh, name_th, name_id, name_vi, description, price, sold_out, option_groups, sort)
    values (
      v_business, p_outlet, v_cat,
      btrim(v_item ->> 'name'),
      coalesce(v_item ->> 'name_ms', ''),
      coalesce(v_item ->> 'name_zh', ''),
      coalesce(v_item ->> 'name_th', ''),
      coalesce(v_item ->> 'name_id', ''),
      coalesce(v_item ->> 'name_vi', ''),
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
