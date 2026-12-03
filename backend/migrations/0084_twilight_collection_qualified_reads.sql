begin;

-- Twilight Collection Phase 1 qualified reading collection.
-- Separate from chapter views and continue-reading progress.

create table if not exists public.reader_qualified_read_sessions (
  user_id uuid not null references public.profiles(id),
  work_id uuid not null references public.works(id),
  chapter_id uuid not null references public.chapters(id),
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  max_progress numeric(6,5) not null default 0.05 check (max_progress between 0 and 1),
  touch_count integer not null default 1 check (touch_count >= 1),
  last_signal text not null default 'open' check (last_signal in ('open', 'progress', 'threshold', 'hide', 'resume')),
  primary key (user_id, chapter_id)
);

alter table public.reader_qualified_read_sessions enable row level security;

drop policy if exists reader_qualified_read_sessions_self_read on public.reader_qualified_read_sessions;
create policy reader_qualified_read_sessions_self_read on public.reader_qualified_read_sessions
  for select to authenticated
  using (user_id = auth.uid());

create table if not exists public.reader_qualified_reads (
  user_id uuid not null references public.profiles(id),
  work_id uuid not null references public.works(id),
  chapter_id uuid not null references public.chapters(id),
  author_id uuid not null references public.authors(id),
  content_type public.work_kind not null,
  work_origin text not null check (work_origin in ('original', 'translation')),
  category_ids uuid[] not null default '{}',
  category_slugs text[] not null default '{}',
  tags_normalized text[] not null default '{}',
  qualified_progress numeric(6,5) not null check (qualified_progress between 0 and 1),
  qualification_status text not null default 'qualified' check (qualification_status in ('qualified', 'revoked')),
  qualification_rule_version integer not null check (qualification_rule_version between 1 and 9999),
  qualified_at timestamptz not null default now(),
  last_read_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  primary key (user_id, chapter_id)
);

create index if not exists reader_qualified_reads_user_time_idx
  on public.reader_qualified_reads (user_id, qualified_at desc);

create index if not exists reader_qualified_reads_work_time_idx
  on public.reader_qualified_reads (work_id, qualified_at desc);

alter table public.reader_qualified_reads enable row level security;

drop policy if exists reader_qualified_reads_self_read on public.reader_qualified_reads;
create policy reader_qualified_reads_self_read on public.reader_qualified_reads
  for select to authenticated
  using (user_id = auth.uid());

create table if not exists public.reader_qualified_read_periods (
  user_id uuid not null references public.profiles(id),
  chapter_id uuid not null references public.chapters(id),
  work_id uuid not null references public.works(id),
  author_id uuid not null references public.authors(id),
  year integer not null check (year between 2000 and 9999),
  month integer not null check (month between 1 and 12),
  content_type public.work_kind not null,
  work_origin text not null check (work_origin in ('original', 'translation')),
  category_ids uuid[] not null default '{}',
  category_slugs text[] not null default '{}',
  tags_normalized text[] not null default '{}',
  first_qualified_at timestamptz not null default now(),
  last_read_at timestamptz not null default now(),
  read_count integer not null default 1 check (read_count >= 1),
  primary key (user_id, chapter_id, year, month)
);

create index if not exists reader_qualified_read_periods_user_idx
  on public.reader_qualified_read_periods (user_id, year desc, month desc);

alter table public.reader_qualified_read_periods enable row level security;

drop policy if exists reader_qualified_read_periods_self_read on public.reader_qualified_read_periods;
create policy reader_qualified_read_periods_self_read on public.reader_qualified_read_periods
  for select to authenticated
  using (user_id = auth.uid());

create or replace function public.collection_normalize_tags(p_tags text[])
returns text[]
language sql
immutable
as $$
  select coalesce(
    array(
      select distinct lower(trim(regexp_replace(v, '\s+', ' ', 'g')))
      from unnest(coalesce(p_tags, '{}'::text[])) as v
      where nullif(trim(regexp_replace(v, '\s+', ' ', 'g')), '') is not null
      order by 1
    ),
    '{}'::text[]
  );
$$;

create or replace function public.collection_resolve_work_category_snapshot(p_work uuid)
returns table (
  category_ids uuid[],
  category_slugs text[]
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  w public.works%rowtype;
begin
  select * into strict w from public.works where id = p_work;

  return query
  with raw_names as (
    select lower(trim(coalesce(w.category, ''))) as normalized
    union
    select lower(trim(t))
    from unnest(coalesce(w.tags, '{}'::text[])) as t
  ),
  matched as (
    select distinct c.id, c.slug
    from public.categories c
    join raw_names r
      on r.normalized <> ''
     and (
       lower(trim(c.name)) = r.normalized
       or lower(trim(c.slug)) = r.normalized
     )
  )
  select
    coalesce(array_agg(m.id order by m.slug), '{}'::uuid[]),
    coalesce(array_agg(m.slug order by m.slug), '{}'::text[])
  from matched m;
end;
$$;

revoke all on function public.collection_resolve_work_category_snapshot(uuid) from public, anon, authenticated, service_role;
grant execute on function public.collection_resolve_work_category_snapshot(uuid) to authenticated, service_role;

create or replace function public.report_qualified_read_progress(
  p_chapter uuid,
  p_progress numeric,
  p_signal text default 'progress'
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  s public.collection_settings%rowtype;
  ch record;
  rp public.reading_progress%rowtype;
  sess public.reader_qualified_read_sessions%rowtype;
  snap record;
  v_progress numeric(6,5);
  v_threshold numeric(6,5);
  v_short_threshold numeric(6,5);
  v_min_seconds integer;
  v_is_short boolean := false;
  v_is_no_scroll boolean := false;
  v_elapsed integer := 0;
  v_now timestamptz := now();
begin
  if uid is null then
    raise exception 'UNAUTHORIZED';
  end if;

  select * into strict s from public.collection_settings where singleton = true;
  if not s.qualified_reads_enabled then
    return jsonb_build_object('accepted', false, 'qualified', false, 'reason', 'DISABLED');
  end if;

  if p_progress is null then
    raise exception 'PROGRESS_REQUIRED';
  end if;

  v_progress := least(0.99, greatest(0.00, p_progress::numeric));

  select
    c.id as chapter_id,
    c.work_id,
    c.content_type,
    c.status as chapter_status,
    c.publish_at,
    c.pricing,
    w.author_id,
    coalesce(w.origin, 'original') as work_origin,
    coalesce(array_length(w.tags, 1), 0) as tag_count,
    coalesce(length(cc.body), 0) as body_len,
    coalesce((select count(*)::int from public.chapter_pages cp where cp.chapter_id = c.id), 0) as page_count
  into strict ch
  from public.chapters c
  join public.works w on w.id = c.work_id
  left join public.chapter_contents cc on cc.chapter_id = c.id
  where c.id = p_chapter;

  if not public.can_read_chapter(p_chapter) then
    return jsonb_build_object('accepted', false, 'qualified', false, 'reason', 'NO_ACCESS');
  end if;

  if public.owns_work(ch.work_id) then
    return jsonb_build_object('accepted', false, 'qualified', false, 'reason', 'OWNER_PREVIEW');
  end if;

  if ch.chapter_status <> 'published' or ch.publish_at is null or ch.publish_at > v_now then
    return jsonb_build_object('accepted', false, 'qualified', false, 'reason', 'NOT_PUBLISHED');
  end if;

  select * into rp
  from public.reading_progress
  where user_id = uid
    and work_id = ch.work_id
    and chapter_id = p_chapter;

  insert into public.reader_qualified_read_sessions (
    user_id, work_id, chapter_id, first_seen_at, last_seen_at, max_progress, touch_count, last_signal
  )
  values (
    uid, ch.work_id, p_chapter, v_now, v_now, greatest(v_progress, 0.05), 1, case when p_signal in ('open', 'progress', 'threshold', 'hide', 'resume') then p_signal else 'progress' end
  )
  on conflict (user_id, chapter_id) do update
  set last_seen_at = excluded.last_seen_at,
      max_progress = greatest(public.reader_qualified_read_sessions.max_progress, excluded.max_progress),
      touch_count = public.reader_qualified_read_sessions.touch_count + 1,
      last_signal = excluded.last_signal
  returning * into sess;

  v_elapsed := greatest(0, extract(epoch from (sess.last_seen_at - sess.first_seen_at))::integer);

  if ch.content_type = 'manga' then
    v_threshold := s.manga_threshold;
    v_short_threshold := 0.55;
    v_min_seconds := s.min_session_seconds_manga;
    v_is_short := ch.page_count > 0 and ch.page_count <= s.short_manga_pages;
    v_is_no_scroll := ch.page_count <= 1;
  else
    v_threshold := s.novel_threshold;
    v_short_threshold := 0.60;
    v_min_seconds := s.min_session_seconds_novel;
    v_is_short := ch.body_len > 0 and ch.body_len <= s.short_novel_chars;
    v_is_no_scroll := ch.body_len > 0 and ch.body_len <= 350;
  end if;

  if v_is_short then
    v_min_seconds := least(v_min_seconds, s.min_session_seconds_short);
  end if;

  if v_is_no_scroll and v_progress < 0.05 then
    v_progress := 0.05;
  end if;

  if rp.user_id is null then
    return jsonb_build_object(
      'accepted', true,
      'qualified', false,
      'reason', 'NO_PROGRESS_ROW',
      'max_progress', sess.max_progress,
      'elapsed_seconds', v_elapsed
    );
  end if;

  if v_elapsed < v_min_seconds then
    return jsonb_build_object(
      'accepted', true,
      'qualified', false,
      'reason', 'MIN_DURATION_NOT_MET',
      'max_progress', sess.max_progress,
      'elapsed_seconds', v_elapsed,
      'required_seconds', v_min_seconds
    );
  end if;

  if not (
    sess.max_progress >= v_threshold
    or (v_is_short and sess.max_progress >= v_short_threshold)
    or (v_is_no_scroll and sess.touch_count >= 2 and sess.max_progress >= 0.05)
  ) then
    return jsonb_build_object(
      'accepted', true,
      'qualified', false,
      'reason', 'THRESHOLD_NOT_MET',
      'max_progress', sess.max_progress,
      'threshold', v_threshold,
      'short_threshold', case when v_is_short then v_short_threshold else null end
    );
  end if;

  if rp.chapter_id <> p_chapter then
    return jsonb_build_object(
      'accepted', true,
      'qualified', false,
      'reason', 'STALE_PROGRESS_ROW'
    );
  end if;

  if rp.position < least(sess.max_progress, greatest(0.05, v_threshold - 0.12)) then
    return jsonb_build_object(
      'accepted', true,
      'qualified', false,
      'reason', 'PROGRESS_MISMATCH',
      'progress_row', rp.position,
      'session_progress', sess.max_progress
    );
  end if;

  select * into snap
  from public.collection_resolve_work_category_snapshot(ch.work_id)
  limit 1;

  insert into public.reader_qualified_reads (
    user_id, work_id, chapter_id, author_id, content_type, work_origin,
    category_ids, category_slugs, tags_normalized, qualified_progress,
    qualification_status, qualification_rule_version, qualified_at, last_read_at
  )
  values (
    uid,
    ch.work_id,
    p_chapter,
    ch.author_id,
    ch.content_type,
    ch.work_origin,
    coalesce(snap.category_ids, '{}'::uuid[]),
    coalesce(snap.category_slugs, '{}'::text[]),
    public.collection_normalize_tags((select tags from public.works where id = ch.work_id)),
    sess.max_progress,
    'qualified',
    s.qualification_rule_version,
    v_now,
    v_now
  )
  on conflict (user_id, chapter_id) do update
  set qualified_progress = greatest(public.reader_qualified_reads.qualified_progress, excluded.qualified_progress),
      last_read_at = excluded.last_read_at,
      category_ids = excluded.category_ids,
      category_slugs = excluded.category_slugs,
      tags_normalized = excluded.tags_normalized,
      qualification_rule_version = excluded.qualification_rule_version
  ;

  insert into public.reader_qualified_read_periods (
    user_id, chapter_id, work_id, author_id, year, month, content_type, work_origin,
    category_ids, category_slugs, tags_normalized, first_qualified_at, last_read_at, read_count
  )
  values (
    uid,
    p_chapter,
    ch.work_id,
    ch.author_id,
    extract(year from v_now)::integer,
    extract(month from v_now)::integer,
    ch.content_type,
    ch.work_origin,
    coalesce(snap.category_ids, '{}'::uuid[]),
    coalesce(snap.category_slugs, '{}'::text[]),
    public.collection_normalize_tags((select tags from public.works where id = ch.work_id)),
    v_now,
    v_now,
    1
  )
  on conflict (user_id, chapter_id, year, month) do update
  set last_read_at = excluded.last_read_at,
      read_count = public.reader_qualified_read_periods.read_count + 1,
      category_ids = excluded.category_ids,
      category_slugs = excluded.category_slugs,
      tags_normalized = excluded.tags_normalized;

  return jsonb_build_object(
    'accepted', true,
    'qualified', true,
    'chapter_id', p_chapter,
    'work_id', ch.work_id,
    'content_type', ch.content_type,
    'work_origin', ch.work_origin,
    'rule_version', s.qualification_rule_version,
    'max_progress', sess.max_progress
  );
end;
$$;

revoke all on function public.report_qualified_read_progress(uuid, numeric, text) from public, anon, authenticated, service_role;
grant execute on function public.report_qualified_read_progress(uuid, numeric, text) to authenticated;

commit;
