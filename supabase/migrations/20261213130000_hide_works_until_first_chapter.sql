-- A public work must have at least one chapter whose release time has arrived.
-- Check chapter fields directly: chapter_visible calls work_visible, so using it here
-- would recurse. Owners/admins retain their existing draft and preview access.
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
      and exists (
        select 1 from public.chapters c
        where c.work_id = w.id
          and c.status = 'published'
          and c.publish_at <= now()
      )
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

-- Public listings must use the same rule even for a logged-in creator, whose
-- RLS owner exception otherwise makes an unreleased work appear in their feed.
create or replace view public.public_catalog_works
with (security_invoker = true)
as select w.* from public.works w where public.work_visible(w.id);

grant select on public.public_catalog_works to anon, authenticated;

-- A direct RPC call must not add views to a work hidden from the public.
create or replace function public.record_work_view(p_work uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v integer;
begin
  if not public.work_visible(p_work) or public.owns_work(p_work) then
    return coalesce((select views from public.works where id = p_work), 0);
  end if;
  update public.works set views = views + 1 where id = p_work returning views into v;
  return coalesce(v, 0);
end;
$$;
