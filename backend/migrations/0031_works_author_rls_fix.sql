-- Fix writer draft create: INSERT…RETURNING was blocked by works_read
-- because owns_work(id) can fail to see the brand-new row under RLS.
-- Use a security-definer author check on author_id (no self-join on works).

create or replace function public.can_author_manage_work(p_author_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.authors a
    join public.profiles p on p.id = a.user_id
    where a.id = p_author_id
      and a.user_id = auth.uid()
      and a.status = 'approved'
      and p.status = 'active'
  );
$$;

revoke all on function public.can_author_manage_work(uuid) from public, anon, authenticated, service_role;
grant execute on function public.can_author_manage_work(uuid) to authenticated, service_role;

drop policy if exists works_author_insert on public.works;
create policy works_author_insert on public.works
  for insert to authenticated
  with check (
    status = 'draft'::public.content_status
    and public.can_author_manage_work(author_id)
  );

drop policy if exists works_author_select on public.works;
create policy works_author_select on public.works
  for select to authenticated
  using (public.can_author_manage_work(author_id));

drop policy if exists works_author_update on public.works;
create policy works_author_update on public.works
  for update to authenticated
  using (
    public.can_author_manage_work(author_id)
    and status in ('draft'::public.content_status, 'pending_review'::public.content_status)
  )
  with check (
    status in ('draft'::public.content_status, 'pending_review'::public.content_status)
    and public.can_author_manage_work(author_id)
  );

-- Belt-and-suspenders: security definer upsert used by the writer form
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
begin
  if auth.uid() is null then raise exception 'LOGIN_REQUIRED'; end if;

  select * into a
  from public.authors
  where user_id = auth.uid() and status = 'approved'
  for update;
  if not found then raise exception 'AUTHOR_UNAVAILABLE'; end if;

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
      author_name = a.display_name
    where w.id = wid and w.author_id = a.id and w.status in ('draft', 'pending_review')
    returning * into row;
    if not found then raise exception 'NOT_FOUND'; end if;
    return row;
  end if;

  insert into public.works (
    author_id, author_name, title, original_title, slug, short_synopsis, synopsis,
    kind, category, category_ids, age_rating, language, series_status, completed,
    rating, free_episode_count, status, is_example_data, cover_path, cover_url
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
    nullif(p_payload->>'cover_url', '')
  )
  returning * into row;

  return row;
end;
$$;

revoke all on function public.writer_upsert_work(jsonb) from public, anon, authenticated, service_role;
grant execute on function public.writer_upsert_work(jsonb) to authenticated;
