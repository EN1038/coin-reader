-- A published work may appear in the public catalog before its first episode.
-- Episode visibility and reader access remain governed by chapter_visible and
-- can_read_chapter, including each episode's release time.
create or replace function public.work_visible(p_work uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.works w
    join public.authors a on a.id = w.author_id
    where w.id = p_work
      and w.status = 'published'
      and w.published_at is not null
      and w.published_at <= now()
      and a.status = 'approved'
      and (
        w.rating = 'general'
        or (
          w.rating = '18+'
          and auth.uid() is not null
          and exists (
            select 1 from public.profiles me
            where me.id = auth.uid()
              and me.status = 'active'
              and coalesce(me.is_adult, false)
          )
        )
      )
  );
$$;

-- Public cards show only released episodes in their counts and update dates.
create or replace view public.public_catalog_works
with (security_invoker = true)
as
select w.*,
  (select count(*)::integer from public.chapters c
   where c.work_id = w.id and c.status = 'published' and c.publish_at <= now())
    as public_chapter_count,
  coalesce((select max(c.publish_at) from public.chapters c
            where c.work_id = w.id and c.status = 'published' and c.publish_at <= now()),
           w.published_at) as public_latest_at
from public.works w
where public.work_visible(w.id);

grant select on public.public_catalog_works to anon, authenticated;
