-- Comments: authors/admins who can preview a chapter must also pass comment RLS.
-- Client isChapterUnlocked already treats owns_work as unlocked; can_read_chapter did not.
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
      and (
        public.is_admin()
        or public.owns_work(c.work_id)
        or (
          public.chapter_visible(c.id)
          and (
            c.pricing = 'free'
            or coalesce(c.coin_price, 0) <= 0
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
        )
      )
  );
$$;

revoke all on function public.can_read_chapter(uuid) from public, anon, authenticated, service_role;
grant execute on function public.can_read_chapter(uuid) to anon, authenticated, service_role;

-- Work-scoped comments on unpublished works: owner/admin preview
drop policy if exists comments_read on public.comments;
create policy comments_read on public.comments for select to anon, authenticated
  using (
    status = 'visible'
    and (
      (chapter_id is not null and public.can_read_chapter(chapter_id))
      or (
        work_id is not null
        and (
          public.work_visible(work_id)
          or public.owns_work(work_id)
          or public.is_admin()
        )
      )
    )
  );

drop policy if exists comments_insert on public.comments;
create policy comments_insert on public.comments for insert to authenticated
  with check (
    user_id = auth.uid()
    and status = 'visible'
    and (
      (chapter_id is not null and public.can_read_chapter(chapter_id))
      or (
        work_id is not null
        and (
          public.work_visible(work_id)
          or public.owns_work(work_id)
          or public.is_admin()
        )
      )
    )
  );

drop policy if exists comment_likes_read on public.comment_likes;
create policy comment_likes_read on public.comment_likes for select to anon, authenticated
  using (
    exists (
      select 1 from public.comments c
      where c.id = comment_id
        and c.status = 'visible'
        and (
          (c.chapter_id is not null and public.can_read_chapter(c.chapter_id))
          or (
            c.work_id is not null
            and (
              public.work_visible(c.work_id)
              or public.owns_work(c.work_id)
              or public.is_admin()
            )
          )
        )
    )
  );

commit;
