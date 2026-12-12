-- Hero banner images move out of hero_banners.image_url (base64 data URIs, ~150–300 KB each,
-- sent to every visitor on every home page load) into a public storage bucket served by the CDN.
-- Admins upload; anyone can read through the public object URL.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('banners', 'banners', true, 2097152, array['image/webp', 'image/jpeg', 'image/png'])
on conflict (id) do update
  set public = true,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists banners_admin_insert on storage.objects;
create policy banners_admin_insert on storage.objects
  for insert to authenticated
  with check (bucket_id = 'banners' and public.is_admin() and name !~ '\.\.');

drop policy if exists banners_admin_update on storage.objects;
create policy banners_admin_update on storage.objects
  for update to authenticated
  using (bucket_id = 'banners' and public.is_admin())
  with check (bucket_id = 'banners' and public.is_admin() and name !~ '\.\.');

drop policy if exists banners_admin_delete on storage.objects;
create policy banners_admin_delete on storage.objects
  for delete to authenticated
  using (bucket_id = 'banners' and public.is_admin());
