-- Public bucket for images embedded in legal/guide pages (admin upload only).
-- Reads go through the public URL (bucket public = true); only admins may write or delete.
-- ไม่มี begin/commit (ตามกติกา supabase/db-migrate.mjs)

insert into storage.buckets (id, name, public)
values ('legal-assets', 'legal-assets', true)
on conflict (id) do update set public = excluded.public;

drop policy if exists legal_assets_admin_insert on storage.objects;
create policy legal_assets_admin_insert on storage.objects
  for insert to authenticated
  with check (bucket_id = 'legal-assets' and public.is_admin());

drop policy if exists legal_assets_admin_delete on storage.objects;
create policy legal_assets_admin_delete on storage.objects
  for delete to authenticated
  using (bucket_id = 'legal-assets' and public.is_admin());
