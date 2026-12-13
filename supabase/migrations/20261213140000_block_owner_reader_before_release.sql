-- Creators can manage their scheduled chapters in CMS but may not open them
-- through the public reader before their publish_at time. Admin preview remains.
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
        or (
          public.owns_work(c.work_id)
          and c.status = 'published'
          and c.publish_at <= now()
        )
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
                  where wp.user_id = auth.uid()
                    and wp.work_id = c.work_id
                    and c.publish_at <= wp.created_at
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
