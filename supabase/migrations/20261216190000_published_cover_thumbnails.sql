-- The original cover remains private. A thumbnail is readable only while its work is published.
drop policy if exists reader_read_published_cover_thumbnails on storage.objects;
create policy reader_read_published_cover_thumbnails on storage.objects
  for select to anon, authenticated
  using (
    bucket_id = 'covers'
    and exists (
      select 1 from public.works w
      where w.status = 'published'
        and w.deleted_at is null
        and w.rating <> '18+'
        and w.cover_path is not null
        and name in (w.cover_path || '.thumb.webp', w.cover_path || '.thumb.jpg')
    )
  );
