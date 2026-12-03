-- Admins must be able to sign/read work covers while reviewing, including works that are not published yet
-- (new works start as pending_review). Existing rules stay: anyone reads published covers, authors read their own folder.
-- ไม่มี begin/commit (ตามกติกา supabase/db-migrate.mjs)

drop policy if exists covers_admin_read on storage.objects;
create policy covers_admin_read on storage.objects
  for select to authenticated
  using (bucket_id = 'covers' and public.is_admin());
