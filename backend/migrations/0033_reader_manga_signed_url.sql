-- Soft-launch: allow readers who can_read_chapter to SELECT manga-pages
-- so client createSignedUrl works after unlock. (Watermark edge path still TODO.)
begin;

create or replace function public.can_read_chapter(p_chapter uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.chapters c
    join public.works w on w.id = c.work_id
    where c.id = p_chapter
      and public.chapter_visible(c.id)
      and (
        c.pricing = 'free'
        or c.number <= coalesce(w.free_episode_count, 0)
        or (
          exists (
            select 1 from public.profiles p
            where p.id = auth.uid() and p.status = 'active'
          )
          and (
            exists (
              select 1 from public.unlocks u
              where u.user_id = auth.uid() and u.chapter_id = c.id
            )
            or exists (
              select 1 from public.work_purchases wp
              where wp.user_id = auth.uid() and wp.work_id = c.work_id
            )
            or (
              coalesce(c.follow_to_read, false)
              and exists (
                select 1 from public.bookshelf b
                where b.user_id = auth.uid() and b.work_id = c.work_id
              )
            )
          )
        )
      )
  );
$$;

revoke all on function public.can_read_chapter(uuid) from public, anon, authenticated, service_role;
grant execute on function public.can_read_chapter(uuid) to anon, authenticated, service_role;

drop policy if exists reader_select_readable_manga_pages on storage.objects;
create policy reader_select_readable_manga_pages on storage.objects
  for select to anon, authenticated
  using (
    bucket_id = 'manga-pages'
    and exists (
      select 1
      from public.chapter_pages cp
      where cp.storage_path = name
        and public.can_read_chapter(cp.chapter_id)
    )
  );

commit;
