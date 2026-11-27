-- Public bucket for menu photos and branding (logo, cover, vouchers).
-- These images are shown on the public QR menu, so reads are public.
-- Paths: <business_id>/<outlet_id>/<file>. Only owners/managers with access
-- to that outlet may upload, replace or delete.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('media', 'media', true, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

create function public.can_edit_media(p_path text) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare
  parts text[] := string_to_array(p_path, '/');
  v_business uuid;
  v_outlet uuid;
  uuid_re constant text := '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
begin
  if array_length(parts, 1) <> 3 or parts[1] !~ uuid_re or parts[2] !~ uuid_re
     or parts[3] !~ '^[A-Za-z0-9_-]{1,80}\.(jpg|jpeg|png|webp)$' then
    return false;
  end if;
  v_business := parts[1]::uuid;
  v_outlet := parts[2]::uuid;
  return exists (select 1 from public.outlets o where o.id = v_outlet and o.business_id = v_business)
    and public.has_business_role(v_business, '{owner,manager}')
    and public.can_access_outlet(v_business, v_outlet);
end $$;

create policy media_select on storage.objects for select to authenticated
  using (bucket_id = 'media' and public.can_edit_media(name));
create policy media_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'media' and public.can_edit_media(name));
create policy media_update on storage.objects for update to authenticated
  using (bucket_id = 'media' and public.can_edit_media(name))
  with check (bucket_id = 'media' and public.can_edit_media(name));
create policy media_delete on storage.objects for delete to authenticated
  using (bucket_id = 'media' and public.can_edit_media(name));
