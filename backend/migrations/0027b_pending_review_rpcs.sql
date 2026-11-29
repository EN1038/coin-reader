-- RPCs that use pending_review (must run after 0027 commits the enum value)
begin;

-- Writer submits chapter for review (does not go live)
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

  if w.kind = 'manga' and c.page_count < 1
     and not exists (select 1 from public.chapter_pages p where p.chapter_id = c.id) then
    raise exception 'NO_PAGES';
  end if;
  if w.kind = 'novel'
     and not exists (select 1 from public.chapter_contents cc where cc.chapter_id = c.id and length(trim(cc.body)) > 0) then
    raise exception 'NO_CONTENT';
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

-- Admin approves pending chapter → published (also promotes work)
create or replace function public.admin_approve_chapter(p_chapter uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  c public.chapters;
  w public.works;
  when_at timestamptz;
begin
  if auth.uid() is null then raise exception 'UNAUTHORIZED'; end if;
  if not public.is_admin() then raise exception 'FORBIDDEN'; end if;

  select * into c from public.chapters where id = p_chapter for update;
  if not found then raise exception 'NOT_FOUND'; end if;
  if c.status <> 'pending_review' then raise exception 'INVALID_STATUS'; end if;
  select * into w from public.works where id = c.work_id for update;

  when_at := least(coalesce(c.publish_at, now()), now());

  update public.chapters
  set status = 'published',
      publish_at = when_at
  where id = c.id
  returning * into c;

  update public.works
  set status = 'published',
      published_at = least(coalesce(w.published_at, when_at), when_at),
      chapter_count = (select count(*)::int from public.chapters ch where ch.work_id = w.id and ch.status = 'published'),
      latest_at = greatest(coalesce(w.latest_at, when_at), when_at)
  where id = w.id;

  perform public.log_chapter_edit(c.id, 'admin_approve');
  return jsonb_build_object('chapter_id', c.id, 'status', c.status, 'work_id', c.work_id);
end;
$$;

revoke all on function public.admin_approve_chapter(uuid) from public, anon, authenticated, service_role;
grant execute on function public.admin_approve_chapter(uuid) to authenticated;

-- Admin rejects → back to draft
create or replace function public.admin_reject_chapter(p_chapter uuid, p_note text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  c public.chapters;
  w public.works;
  note text := left(trim(coalesce(p_note, '')), 200);
begin
  if auth.uid() is null then raise exception 'UNAUTHORIZED'; end if;
  if not public.is_admin() then raise exception 'FORBIDDEN'; end if;

  select * into c from public.chapters where id = p_chapter for update;
  if not found then raise exception 'NOT_FOUND'; end if;
  if c.status <> 'pending_review' then raise exception 'INVALID_STATUS'; end if;
  select * into w from public.works where id = c.work_id for update;

  update public.chapters
  set status = 'draft'
  where id = c.id
  returning * into c;

  if w.status = 'pending_review'
     and not exists (
       select 1 from public.chapters ch
       where ch.work_id = w.id and ch.status in ('published', 'pending_review') and ch.id <> c.id
     ) then
    update public.works set status = 'draft' where id = w.id;
  end if;

  perform public.log_chapter_edit(
    c.id,
    case when note = '' then 'admin_reject' else 'admin_reject: ' || note end
  );
  return jsonb_build_object('chapter_id', c.id, 'status', c.status, 'work_id', c.work_id);
end;
$$;

revoke all on function public.admin_reject_chapter(uuid, text) from public, anon, authenticated, service_role;
grant execute on function public.admin_reject_chapter(uuid, text) to authenticated;

-- Author can edit draft + pending_review chapters (status change to pending via RPC)
drop policy if exists chapters_author on public.chapters;
create policy chapters_author on public.chapters
  for all to authenticated
  using (public.owns_work(work_id) and status in ('draft', 'pending_review'))
  with check (public.owns_work(work_id) and status in ('draft', 'pending_review'));

drop policy if exists contents_author on public.chapter_contents;
create policy contents_author on public.chapter_contents
  for all to authenticated
  using (exists (
    select 1 from public.chapters c
    where c.id = chapter_id and c.status in ('draft', 'pending_review') and public.owns_work(c.work_id)
  ))
  with check (exists (
    select 1 from public.chapters c
    where c.id = chapter_id and c.status in ('draft', 'pending_review')
      and c.content_type = 'novel' and public.owns_work(c.work_id)
  ));

drop policy if exists pages_author on public.chapter_pages;
create policy pages_author on public.chapter_pages
  for all to authenticated
  using (exists (
    select 1 from public.chapters c
    where c.id = chapter_id and c.status in ('draft', 'pending_review') and public.owns_work(c.work_id)
  ))
  with check (exists (
    select 1 from public.chapters c
    where c.id = chapter_id and c.status in ('draft', 'pending_review')
      and c.content_type = 'manga' and public.owns_work(c.work_id)
  )
  and storage_path like auth.uid()::text || '/' || chapter_id::text || '/%'
  and storage_path !~ '\.\.');

-- Work metadata editable while draft or pending_review
drop policy if exists works_author_update on public.works;
create policy works_author_update on public.works
  for update to authenticated
  using (public.owns_work(id) and status in ('draft', 'pending_review'))
  with check (
    status in ('draft', 'pending_review')
    and exists (
      select 1 from public.authors a
      where a.id = author_id and a.user_id = auth.uid() and a.status = 'approved'
    )
  );

commit;
