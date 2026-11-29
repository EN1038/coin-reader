-- Work access: phone gate + country allow/block lists
begin;

alter table public.works
  add column if not exists require_phone_verify boolean not null default false,
  add column if not exists country_access_mode text not null default 'none',
  add column if not exists country_codes text[] not null default '{}';

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'works_country_access_mode_check'
  ) then
    alter table public.works
      add constraint works_country_access_mode_check
      check (country_access_mode in ('none', 'block', 'allow'));
  end if;
end $$;

alter table public.profiles
  add column if not exists phone text,
  add column if not exists phone_verified_at timestamptz;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'profiles_phone_check'
  ) then
    alter table public.profiles
      add constraint profiles_phone_check
      check (phone is null or length(trim(phone)) between 9 and 20);
  end if;
end $$;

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
  v_phone boolean := coalesce((p_payload->>'require_phone_verify')::boolean, false);
  v_mode text := coalesce(nullif(trim(p_payload->>'country_access_mode'), ''), 'none');
  v_codes text[] := coalesce(
    (select array_agg(upper(x)) from jsonb_array_elements_text(coalesce(p_payload->'country_codes', '[]'::jsonb)) as t(x)),
    '{}'::text[]
  );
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
  if v_mode not in ('none', 'block', 'allow') then
    raise exception 'INVALID_COUNTRY_MODE';
  end if;
  if v_mode = 'none' then
    v_codes := '{}'::text[];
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
      origin = case when w.status = 'published' then w.origin else v_origin end,
      rights_attested_at = case
        when v_attest then coalesce(w.rights_attested_at, now())
        else w.rights_attested_at
      end,
      require_phone_verify = case
        when p_payload ? 'require_phone_verify' then v_phone
        else w.require_phone_verify
      end,
      country_access_mode = case
        when p_payload ? 'country_access_mode' then v_mode
        else w.country_access_mode
      end,
      country_codes = case
        when p_payload ? 'country_codes' or p_payload ? 'country_access_mode' then v_codes
        else w.country_codes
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
    origin, rights_attested_at, require_phone_verify, country_access_mode, country_codes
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
    'pending_review',
    false,
    nullif(p_payload->>'cover_path', ''),
    nullif(p_payload->>'cover_url', ''),
    v_origin,
    case when v_attest then now() else null end,
    v_phone,
    v_mode,
    v_codes
  )
  returning * into row;

  return row;
end;
$$;

revoke all on function public.writer_upsert_work(jsonb) from public, anon, authenticated, service_role;
grant execute on function public.writer_upsert_work(jsonb) to authenticated;

-- Access-only save from side panel
create or replace function public.writer_save_work_access(
  p_work_id uuid,
  p_require_phone boolean,
  p_country_mode text,
  p_country_codes text[]
)
returns public.works
language plpgsql
security definer
set search_path = ''
as $$
declare
  a public.authors;
  row public.works;
  v_mode text := coalesce(nullif(trim(p_country_mode), ''), 'none');
  v_codes text[] := coalesce(
    (select array_agg(distinct upper(trim(x))) from unnest(coalesce(p_country_codes, '{}'::text[])) as t(x) where length(trim(x)) = 2),
    '{}'::text[]
  );
begin
  if auth.uid() is null then raise exception 'LOGIN_REQUIRED'; end if;
  select * into a from public.authors where user_id = auth.uid() and status = 'approved';
  if not found then raise exception 'AUTHOR_UNAVAILABLE'; end if;
  if v_mode not in ('none', 'block', 'allow') then raise exception 'INVALID_COUNTRY_MODE'; end if;
  if v_mode = 'none' then v_codes := '{}'::text[]; end if;

  update public.works w
  set
    require_phone_verify = coalesce(p_require_phone, false),
    country_access_mode = v_mode,
    country_codes = v_codes
  where w.id = p_work_id
    and w.author_id = a.id
    and w.status in ('draft', 'pending_review', 'published')
  returning * into row;
  if not found then raise exception 'NOT_FOUND'; end if;
  return row;
end;
$$;

revoke all on function public.writer_save_work_access(uuid, boolean, text, text[]) from public, anon, authenticated, service_role;
grant execute on function public.writer_save_work_access(uuid, boolean, text, text[]) to authenticated;

-- Soft-launch phone verify: store number + mark verified (no SMS provider yet)
create or replace function public.reader_verify_phone(p_phone text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  phone_clean text := regexp_replace(trim(coalesce(p_phone, '')), '[^0-9+]', '', 'g');
begin
  if auth.uid() is null then raise exception 'LOGIN_REQUIRED'; end if;
  if length(phone_clean) < 9 or length(phone_clean) > 20 then
    raise exception 'INVALID_PHONE';
  end if;
  update public.profiles
  set phone = phone_clean, phone_verified_at = now()
  where id = auth.uid();
  return jsonb_build_object(
    'phone', phone_clean,
    'phone_verified_at', now()
  );
end;
$$;

revoke all on function public.reader_verify_phone(text) from public, anon, authenticated, service_role;
grant execute on function public.reader_verify_phone(text) to authenticated;

commit;
