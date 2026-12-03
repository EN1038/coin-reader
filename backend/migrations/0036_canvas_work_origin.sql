-- Canvas: work.origin + approve-by-work; original works self-publish chapters after approval
begin;

alter table public.works
  add column if not exists origin text not null default 'original';

alter table public.works
  drop constraint if exists works_origin_check;
alter table public.works
  add constraint works_origin_check
  check (origin in ('original', 'translation'));

alter table public.works
  add column if not exists rights_attested_at timestamptz;

alter table public.works
  add column if not exists canvas_approved_at timestamptz;

-- Existing catalog rows without explicit origin stay original (Canvas-first soft launch)
update public.works set origin = coalesce(nullif(origin, ''), 'original') where true;

create or replace function public.writer_upsert_work(p_payload jsonb)
returns public.works
language plpgsql
security definer
set search_path = ''
as $$
declare
  a public.authors;
  wid uuid := nullif(p_payload->>'id', '')::uuid;
  row public.works;
  v_slug text := trim(coalesce(p_payload->>'slug', ''));
  v_origin text := coalesce(nullif(trim(p_payload->>'origin'), ''), 'original');
  v_attest boolean := coalesce((p_payload->>'rights_attested')::boolean, false);
begin
  if auth.uid() is null then raise exception 'LOGIN_REQUIRED'; end if;

  select * into a
  from public.authors
  where user_id = auth.uid() and status = 'approved'
  for update;
  if not found then raise exception 'AUTHOR_UNAVAILABLE'; end if;

  if v_origin not in ('original', 'translation') then
    raise exception 'INVALID_ORIGIN';
  end if;
  if v_origin = 'original' and not v_attest and wid is null then
    raise exception 'RIGHTS_REQUIRED';
  end if;

  if wid is not null then
    update public.works w set
      title = trim(p_payload->>'title'),
      original_title = trim(coalesce(p_payload->>'original_title', '')),
      slug = v_slug,
      short_synopsis = left(trim(coalesce(p_payload->>'short_synopsis', '')), 140),
      synopsis = trim(coalesce(p_payload->>'synopsis', '')),
      kind = (p_payload->>'kind')::public.work_kind,
      category = coalesce(nullif(trim(p_payload->>'category'), ''), w.category),
      category_ids = coalesce(
        (select array_agg(x) from jsonb_array_elements_text(coalesce(p_payload->'category_ids', '[]'::jsonb)) as t(x)),
        w.category_ids
      ),
      age_rating = coalesce(p_payload->>'age_rating', w.age_rating),
      language = coalesce(p_payload->>'language', w.language),
      series_status = coalesce(p_payload->>'series_status', w.series_status),
      completed = coalesce((p_payload->>'series_status') = 'completed', w.completed),
      rating = (case when coalesce(p_payload->>'age_rating', w.age_rating) = '18' then '18+' else 'general' end)::public.content_rating,
      free_episode_count = coalesce((p_payload->>'free_episode_count')::int, w.free_episode_count),
      cover_path = case when p_payload ? 'cover_path' then nullif(p_payload->>'cover_path', '') else w.cover_path end,
      cover_url = case when p_payload ? 'cover_url' then nullif(p_payload->>'cover_url', '') else w.cover_url end,
      author_name = a.display_name,
      -- origin locked after first publish/approve
      origin = case when w.status = 'published' then w.origin else v_origin end,
      rights_attested_at = case
        when v_attest then coalesce(w.rights_attested_at, now())
        else w.rights_attested_at
      end
    where w.id = wid and w.author_id = a.id and w.status in ('draft', 'pending_review')
    returning * into row;
    if not found then raise exception 'NOT_FOUND'; end if;
    return row;
  end if;

  insert into public.works (
    author_id, author_name, title, original_title, slug, short_synopsis, synopsis,
    kind, category, category_ids, age_rating, language, series_status, completed,
    rating, free_episode_count, status, is_example_data, cover_path, cover_url,
    origin, rights_attested_at
  ) values (
    a.id,
    a.display_name,
    trim(p_payload->>'title'),
    trim(coalesce(p_payload->>'original_title', '')),
    v_slug,
    left(trim(coalesce(p_payload->>'short_synopsis', '')), 140),
    trim(coalesce(p_payload->>'synopsis', '')),
    (p_payload->>'kind')::public.work_kind,
    coalesce(nullif(trim(p_payload->>'category'), ''), ''),
    coalesce(
      (select array_agg(x) from jsonb_array_elements_text(coalesce(p_payload->'category_ids', '[]'::jsonb)) as t(x)),
      '{}'::text[]
    ),
    coalesce(p_payload->>'age_rating', 'all'),
    coalesce(p_payload->>'language', 'th'),
    coalesce(p_payload->>'series_status', 'ongoing'),
    coalesce(p_payload->>'series_status', 'ongoing') = 'completed',
    (case when coalesce(p_payload->>'age_rating', 'all') = '18' then '18+' else 'general' end)::public.content_rating,
    greatest(coalesce((p_payload->>'free_episode_count')::int, 0), 0),
    'draft',
    false,
    nullif(p_payload->>'cover_path', ''),
    nullif(p_payload->>'cover_url', ''),
    v_origin,
    case when v_attest then now() else null end
  )
  returning * into row;

  return row;
end;
$$;

revoke all on function public.writer_upsert_work(jsonb) from public, anon, authenticated, service_role;
grant execute on function public.writer_upsert_work(jsonb) to authenticated;

-- Canvas / first submit: chapter → pending_review, work → pending_review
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

  -- Canvas already approved: self-publish instead
  if w.status = 'published' and coalesce(w.origin, 'original') = 'original' then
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

-- Self-publish chapters only for approved Canvas (original) works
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

  if not (w.status = 'published' and coalesce(w.origin, 'original') = 'original') then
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

-- Approve entire work once (all pending chapters go live)
create or replace function public.admin_approve_work(p_work uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  w public.works;
  when_at timestamptz := now();
  approved_count int := 0;
begin
  if auth.uid() is null then raise exception 'UNAUTHORIZED'; end if;
  if not public.is_admin() then raise exception 'FORBIDDEN'; end if;

  select * into w from public.works where id = p_work for update;
  if not found then raise exception 'NOT_FOUND'; end if;
  if w.status <> 'pending_review' then raise exception 'INVALID_STATUS'; end if;

  update public.chapters
  set status = 'published',
      publish_at = least(coalesce(publish_at, when_at), when_at)
  where work_id = p_work
    and status = 'pending_review';

  get diagnostics approved_count = row_count;

  update public.works
  set status = 'published',
      published_at = least(coalesce(published_at, when_at), when_at),
      canvas_approved_at = case
        when coalesce(origin, 'original') = 'original' then coalesce(canvas_approved_at, when_at)
        else canvas_approved_at
      end,
      chapter_count = (select count(*)::int from public.chapters ch where ch.work_id = p_work and ch.status = 'published'),
      latest_at = greatest(coalesce(latest_at, when_at), when_at)
  where id = p_work
  returning * into w;

  return jsonb_build_object(
    'work_id', w.id,
    'status', w.status,
    'origin', w.origin,
    'chapters_approved', approved_count,
    'canvas_approved_at', w.canvas_approved_at
  );
end;
$$;

revoke all on function public.admin_approve_work(uuid) from public, anon, authenticated, service_role;
grant execute on function public.admin_approve_work(uuid) to authenticated;

create or replace function public.admin_reject_work(p_work uuid, p_note text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  w public.works;
begin
  if auth.uid() is null then raise exception 'UNAUTHORIZED'; end if;
  if not public.is_admin() then raise exception 'FORBIDDEN'; end if;

  select * into w from public.works where id = p_work for update;
  if not found then raise exception 'NOT_FOUND'; end if;
  if w.status <> 'pending_review' then raise exception 'INVALID_STATUS'; end if;

  update public.chapters
  set status = 'draft'
  where work_id = p_work and status = 'pending_review';

  update public.works
  set status = 'draft'
  where id = p_work
  returning * into w;

  return jsonb_build_object(
    'work_id', w.id,
    'status', w.status,
    'note', nullif(trim(coalesce(p_note, '')), '')
  );
end;
$$;

revoke all on function public.admin_reject_work(uuid, text) from public, anon, authenticated, service_role;
grant execute on function public.admin_reject_work(uuid, text) to authenticated;

commit;
