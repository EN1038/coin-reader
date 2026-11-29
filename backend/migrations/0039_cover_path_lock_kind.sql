-- Soft-launch: covers by path only (no persisted signed URL),
-- lock work kind after publish, allow reading published covers.

begin;

-- Readers (and writers) can sign/download covers of published works
drop policy if exists reader_read_published_covers on storage.objects;
create policy reader_read_published_covers on storage.objects
  for select to anon, authenticated
  using (
    bucket_id = 'covers'
    and exists (
      select 1
      from public.works w
      where w.status = 'published'
        and w.cover_path is not null
        and w.cover_path = name
    )
  );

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
  v_has_cover_path boolean := p_payload ? 'cover_path';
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
      -- kind locked after publish (same as origin)
      kind = case
        when w.status = 'published' then w.kind
        else (p_payload->>'kind')::public.work_kind
      end,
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
      cover_path = case
        when v_has_cover_path then nullif(p_payload->>'cover_path', '')
        else w.cover_path
      end,
      -- never persist temporary signed URLs — keep path only
      cover_url = case
        when v_has_cover_path then null
        else w.cover_url
      end,
      author_name = a.display_name,
      origin = case when w.status = 'published' then w.origin else v_origin end,
      rights_attested_at = case
        when v_attest then coalesce(w.rights_attested_at, now())
        else w.rights_attested_at
      end
    where w.id = wid
      and w.author_id = a.id
      and w.status in ('draft', 'pending_review', 'published')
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
    null,
    v_origin,
    case when v_attest then now() else null end
  )
  returning * into row;

  return row;
end;
$$;

revoke all on function public.writer_upsert_work(jsonb) from public, anon, authenticated, service_role;
grant execute on function public.writer_upsert_work(jsonb) to authenticated;

-- Clear legacy persisted signed URLs when a path exists (keep path as source of truth)
update public.works
set cover_url = null
where cover_path is not null
  and cover_url is not null
  and cover_url like 'http%';

commit;
