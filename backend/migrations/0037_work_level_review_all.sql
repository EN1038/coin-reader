-- Work-level review for ALL works (not only Canvas originals).
-- First submit → work pending_review; after admin_approve_work, later chapters self-publish.
begin;

create or replace function public.submit_chapter_for_review(
  p_chapter uuid,
  p_publish_at timestamptz default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  c public.chapters;
  w public.works;
  when_at timestamptz := coalesce(p_publish_at, now());
begin
  if auth.uid() is null then raise exception 'UNAUTHORIZED'; end if;
  select * into c from public.chapters where id = p_chapter for update;
  if not found then raise exception 'NOT_FOUND'; end if;
  if not public.owns_work(c.work_id) then raise exception 'FORBIDDEN'; end if;
  if c.status not in ('draft', 'pending_review', 'suspended') then
    raise exception 'INVALID_STATUS';
  end if;
  select * into w from public.works where id = c.work_id for update;

  -- Work already approved: self-publish chapter (any origin)
  if w.status = 'published' then
    return public.publish_chapter(p_chapter, when_at);
  end if;

  if w.kind = 'manga' and c.page_count < 1
     and not exists (select 1 from public.chapter_pages p where p.chapter_id = c.id) then
    raise exception 'NO_PAGES';
  end if;
  if w.kind = 'novel'
     and not exists (select 1 from public.chapter_contents cc where cc.chapter_id = c.id and length(trim(cc.body)) > 0) then
    raise exception 'NO_CONTENT';
  end if;

  if coalesce(w.origin, 'original') = 'original'
     and w.rights_attested_at is null then
    raise exception 'RIGHTS_REQUIRED';
  end if;

  update public.chapters
  set status = 'pending_review',
      publish_at = when_at,
      page_count = coalesce((select count(*)::int from public.chapter_pages p where p.chapter_id = c.id), c.page_count)
  where id = c.id
  returning * into c;

  if w.status in ('draft', 'pending_review') then
    update public.works
    set status = 'pending_review',
        latest_at = when_at
    where id = w.id;
  else
    update public.works
    set latest_at = greatest(coalesce(w.latest_at, when_at), when_at)
    where id = w.id;
  end if;

  perform public.log_chapter_edit(c.id, 'submit_for_review');
  return jsonb_build_object(
    'chapter_id', c.id,
    'status', c.status,
    'publish_at', c.publish_at,
    'work_id', c.work_id
  );
end;
$$;

revoke all on function public.submit_chapter_for_review(uuid, timestamptz) from public, anon, authenticated, service_role;
grant execute on function public.submit_chapter_for_review(uuid, timestamptz) to authenticated;

create or replace function public.publish_chapter(p_chapter uuid, p_publish_at timestamptz default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  c public.chapters;
  w public.works;
  when_at timestamptz := coalesce(p_publish_at, now());
begin
  if auth.uid() is null then raise exception 'UNAUTHORIZED'; end if;
  select * into c from public.chapters where id = p_chapter for update;
  if not found then raise exception 'NOT_FOUND'; end if;
  if not public.owns_work(c.work_id) then raise exception 'FORBIDDEN'; end if;
  if c.status not in ('draft', 'pending_review', 'suspended', 'published') then
    raise exception 'INVALID_STATUS';
  end if;
  select * into w from public.works where id = c.work_id for update;

  -- Self-publish only after the work itself was approved
  if w.status <> 'published' then
    raise exception 'REVIEW_REQUIRED';
  end if;

  if w.kind = 'manga' and c.page_count < 1
     and not exists (select 1 from public.chapter_pages p where p.chapter_id = c.id) then
    raise exception 'NO_PAGES';
  end if;
  if w.kind = 'novel'
     and not exists (select 1 from public.chapter_contents cc where cc.chapter_id = c.id and length(trim(cc.body)) > 0) then
    raise exception 'NO_CONTENT';
  end if;

  update public.chapters
  set status = 'published',
      publish_at = when_at,
      page_count = coalesce((select count(*)::int from public.chapter_pages p where p.chapter_id = c.id), c.page_count)
  where id = c.id
  returning * into c;

  update public.works
  set chapter_count = (select count(*)::int from public.chapters ch where ch.work_id = w.id and ch.status = 'published'),
      latest_at = greatest(coalesce(w.latest_at, when_at), when_at)
  where id = w.id;

  perform public.log_chapter_edit(c.id, 'publish');
  return jsonb_build_object(
    'chapter_id', c.id,
    'status', c.status,
    'publish_at', c.publish_at,
    'work_id', c.work_id
  );
end;
$$;

revoke all on function public.publish_chapter(uuid, timestamptz) from public, anon, authenticated, service_role;
grant execute on function public.publish_chapter(uuid, timestamptz) to authenticated;

commit;
