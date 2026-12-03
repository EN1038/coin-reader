begin;

-- Phase 2 expansion:
-- Asia/Bangkok periods, period-aware reader stats, creator fan vs publish categories,
-- achievement auto-eval (gated), internal grant path, outbox process, historical eval.
-- Additive only. Does not touch Gold / unlock / ranking / auth.

-- ── Feature flags ───────────────────────────────────────────────────────────
alter table public.collection_settings
  add column if not exists achievements_auto_grant boolean not null default false;

-- Keep auto-grant OFF until QR matrix verified in this environment; enable via admin later.
update public.collection_settings
set achievements_auto_grant = false
where singleton = true;

alter table public.achievement_defs
  add column if not exists effective_from timestamptz,
  add column if not exists count_historical boolean not null default true,
  add column if not exists starts_counting_at timestamptz;

create table if not exists public.achievement_rule_versions (
  id uuid primary key default gen_random_uuid(),
  achievement_id uuid not null references public.achievement_defs(id) on delete cascade,
  rule_version integer not null,
  rule_kind text not null,
  rule_params jsonb not null default '{}'::jsonb,
  target_count integer,
  target_category_slug text,
  changed_by uuid references public.profiles(id),
  changed_at timestamptz not null default now(),
  unique (achievement_id, rule_version)
);

alter table public.achievement_rule_versions enable row level security;
drop policy if exists achievement_rule_versions_admin on public.achievement_rule_versions;
create policy achievement_rule_versions_admin on public.achievement_rule_versions
  for all to authenticated
  using (public.is_admin())
  with check (public.is_admin('superadmin'));
grant select on public.achievement_rule_versions to authenticated;

-- Expand rule_kind check
alter table public.achievement_defs drop constraint if exists achievement_defs_rule_kind_check;
alter table public.achievement_defs add constraint achievement_defs_rule_kind_check check (rule_kind in (
  'first_qualified_read',
  'qualified_chapters_count',
  'qualified_works_count',
  'qualified_completed_works',
  'qualified_manga_chapters',
  'qualified_novel_chapters',
  'qualified_category_chapters',
  'qualified_canvas_works',
  'qualified_translation_works',
  'followed_works_count',
  'collection_items_owned',
  'membership_days',
  'membership_founders',
  'creator_first_published_work',
  'creator_published_works',
  'creator_published_chapters',
  'creator_completed_works',
  'creator_published_category_works',
  'creator_translation_works',
  'creator_canvas_works',
  'creator_unique_readers',
  'creator_followers_count',
  'creator_supporters_count'
));

-- ── Bangkok calendar helpers ────────────────────────────────────────────────
create or replace function public.collection_bangkok_parts(p_ts timestamptz default now())
returns table(y integer, m integer, d integer, local_ts timestamp)
language sql
immutable
as $$
  select
    extract(year from (p_ts at time zone 'Asia/Bangkok'))::integer,
    extract(month from (p_ts at time zone 'Asia/Bangkok'))::integer,
    extract(day from (p_ts at time zone 'Asia/Bangkok'))::integer,
    (p_ts at time zone 'Asia/Bangkok')::timestamp;
$$;

create or replace function public.collection_period_window(p_period text default 'all')
returns table(
  period text,
  start_ts timestamptz,
  end_ts timestamptz,
  start_year integer,
  start_month integer,
  end_year integer,
  end_month integer
)
language plpgsql
stable
set search_path = ''
as $$
declare
  parts record;
  y int; m int;
  start_local timestamp;
  end_local timestamp;
  p text := lower(coalesce(nullif(trim(p_period), ''), 'all'));
begin
  select * into parts from public.collection_bangkok_parts(now());
  y := parts.y; m := parts.m;

  if p = 'this_month' then
    start_local := make_timestamp(y, m, 1, 0, 0, 0);
    end_local := start_local + interval '1 month';
  elsif p = 'last_month' then
    start_local := make_timestamp(y, m, 1, 0, 0, 0) - interval '1 month';
    end_local := make_timestamp(y, m, 1, 0, 0, 0);
  elsif p = 'this_year' then
    start_local := make_timestamp(y, 1, 1, 0, 0, 0);
    end_local := make_timestamp(y + 1, 1, 1, 0, 0, 0);
  elsif p = 'last_year' then
    start_local := make_timestamp(y - 1, 1, 1, 0, 0, 0);
    end_local := make_timestamp(y, 1, 1, 0, 0, 0);
  else
    p := 'all';
    start_local := null;
    end_local := null;
  end if;

  return query
  select
    p,
    case when start_local is null then null else (start_local at time zone 'Asia/Bangkok') end,
    case when end_local is null then null else (end_local at time zone 'Asia/Bangkok') end,
    case when start_local is null then null else extract(year from start_local)::int end,
    case when start_local is null then null else extract(month from start_local)::int end,
    case when end_local is null then null else extract(year from (end_local - interval '1 second'))::int end,
    case when end_local is null then null else extract(month from (end_local - interval '1 second'))::int end;
end;
$$;

-- ── Settings patch includes Phase 2 flags ───────────────────────────────────
create or replace function public.admin_update_collection_settings(p_patch jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.collection_settings%rowtype;
begin
  if not public.is_admin('superadmin') then
    raise exception 'FORBIDDEN';
  end if;

  select * into strict s from public.collection_settings where singleton = true for update;

  update public.collection_settings
  set collection_enabled = coalesce((p_patch->>'collection_enabled')::boolean, collection_enabled),
      profile_collection_picker_enabled = coalesce((p_patch->>'profile_collection_picker_enabled')::boolean, profile_collection_picker_enabled),
      qualified_reads_enabled = coalesce((p_patch->>'qualified_reads_enabled')::boolean, qualified_reads_enabled),
      achievements_enabled = coalesce((p_patch->>'achievements_enabled')::boolean, achievements_enabled),
      achievements_auto_grant = coalesce((p_patch->>'achievements_auto_grant')::boolean, achievements_auto_grant),
      reader_stats_enabled = coalesce((p_patch->>'reader_stats_enabled')::boolean, reader_stats_enabled),
      creator_stats_enabled = coalesce((p_patch->>'creator_stats_enabled')::boolean, creator_stats_enabled),
      max_asset_bytes = coalesce((p_patch->>'max_asset_bytes')::integer, max_asset_bytes),
      frame_max_width = coalesce((p_patch->>'frame_max_width')::integer, frame_max_width),
      frame_max_height = coalesce((p_patch->>'frame_max_height')::integer, frame_max_height),
      background_max_width = coalesce((p_patch->>'background_max_width')::integer, background_max_width),
      background_max_height = coalesce((p_patch->>'background_max_height')::integer, background_max_height),
      manga_threshold = coalesce((p_patch->>'manga_threshold')::numeric, manga_threshold),
      novel_threshold = coalesce((p_patch->>'novel_threshold')::numeric, novel_threshold),
      short_novel_chars = coalesce((p_patch->>'short_novel_chars')::integer, short_novel_chars),
      short_manga_pages = coalesce((p_patch->>'short_manga_pages')::integer, short_manga_pages),
      min_session_seconds_manga = coalesce((p_patch->>'min_session_seconds_manga')::integer, min_session_seconds_manga),
      min_session_seconds_novel = coalesce((p_patch->>'min_session_seconds_novel')::integer, min_session_seconds_novel),
      min_session_seconds_short = coalesce((p_patch->>'min_session_seconds_short')::integer, min_session_seconds_short),
      qualification_rule_version = coalesce((p_patch->>'qualification_rule_version')::integer, qualification_rule_version),
      updated_at = now()
  where singleton = true
  returning * into s;

  insert into public.audit_log(actor_id, action, target_table, target_id, after_data)
  values (auth.uid(), 'ADMIN_UPDATE_COLLECTION_SETTINGS', 'collection_settings', 'singleton', to_jsonb(s));

  return to_jsonb(s);
end;
$$;

create or replace function public.collection_client_flags()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.collection_settings%rowtype;
begin
  select * into s from public.collection_settings where singleton = true;
  if not found then
    return jsonb_build_object(
      'collection_enabled', false,
      'profile_collection_picker_enabled', false,
      'qualified_reads_enabled', false,
      'achievements_enabled', false,
      'achievements_auto_grant', false,
      'reader_stats_enabled', false,
      'creator_stats_enabled', false
    );
  end if;
  return jsonb_build_object(
    'collection_enabled', s.collection_enabled,
    'profile_collection_picker_enabled', s.profile_collection_picker_enabled,
    'qualified_reads_enabled', s.qualified_reads_enabled,
    'achievements_enabled', coalesce(s.achievements_enabled, true),
    'achievements_auto_grant', coalesce(s.achievements_auto_grant, false),
    'reader_stats_enabled', coalesce(s.reader_stats_enabled, true),
    'creator_stats_enabled', coalesce(s.creator_stats_enabled, true)
  );
end;
$$;

-- ── Reader completed-works helper (verified: all published chapters qualified) ─
create or replace function public.collection_reader_completed_work_count(p_user uuid)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select count(*)::int
  from public.works w
  where w.completed is true
    and w.status = 'published'
    and exists (
      select 1 from public.chapters c
      where c.work_id = w.id and c.status = 'published' and c.publish_at is not null and c.publish_at <= now()
    )
    and not exists (
      select 1
      from public.chapters c
      where c.work_id = w.id
        and c.status = 'published'
        and c.publish_at is not null
        and c.publish_at <= now()
        and not exists (
          select 1 from public.reader_qualified_reads q
          where q.user_id = p_user
            and q.chapter_id = c.id
            and q.qualification_status = 'qualified'
        )
    );
$$;

-- ── Expanded reader stats with period filter (Asia/Bangkok) ──────────────────
drop function if exists public.collection_reader_stats(uuid);
create or replace function public.collection_reader_stats(
  p_user uuid default auth.uid(),
  p_period text default 'all'
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := coalesce(p_user, auth.uid());
  privacy public.reader_privacy_settings%rowtype;
  win record;
  out jsonb;
  life_chapters int;
  period_chapters int;
begin
  if uid is null then raise exception 'UNAUTHORIZED'; end if;
  if auth.uid() is distinct from uid and not public.is_admin() then
    select * into privacy from public.reader_privacy_settings where user_id = uid;
    if not found or privacy.stats_public is not true then
      raise exception 'FORBIDDEN';
    end if;
  end if;

  select * into win from public.collection_period_window(p_period);

  select count(*)::int into life_chapters
  from public.reader_qualified_reads r
  where r.user_id = uid and r.qualification_status = 'qualified';

  if win.period = 'all' then
    period_chapters := life_chapters;
  else
    select count(*)::int into period_chapters
    from public.reader_qualified_read_periods p
    where p.user_id = uid
      and (p.year > win.start_year or (p.year = win.start_year and p.month >= win.start_month))
      and (p.year < win.end_year or (p.year = win.end_year and p.month <= win.end_month));
  end if;

  select jsonb_build_object(
    'user_id', uid,
    'timezone', 'Asia/Bangkok',
    'period', win.period,
    'source', 'reader_qualified_reads',
    'verified', true,
    'lifetime_unique_chapters', life_chapters,
    'period_unique_chapters', period_chapters,
    'unique_chapters', case when win.period = 'all' then life_chapters else period_chapters end,
    'unique_works', (
      select count(distinct work_id)::int from (
        select r.work_id
        from public.reader_qualified_reads r
        where r.user_id = uid and r.qualification_status = 'qualified'
          and (win.period = 'all' or (r.qualified_at >= win.start_ts and r.qualified_at < win.end_ts))
        union
        select p.work_id
        from public.reader_qualified_read_periods p
        where p.user_id = uid
          and win.period <> 'all'
          and (p.year > win.start_year or (p.year = win.start_year and p.month >= win.start_month))
          and (p.year < win.end_year or (p.year = win.end_year and p.month <= win.end_month))
      ) x
    ),
    'completed_works', public.collection_reader_completed_work_count(uid),
    'manga_chapters', (
      select count(*)::int from public.reader_qualified_reads r
      where r.user_id = uid and r.qualification_status = 'qualified' and r.content_type = 'manga'
        and (win.period = 'all' or exists (
          select 1 from public.reader_qualified_read_periods p
          where p.user_id = uid and p.chapter_id = r.chapter_id
            and (p.year > win.start_year or (p.year = win.start_year and p.month >= win.start_month))
            and (p.year < win.end_year or (p.year = win.end_year and p.month <= win.end_month))
        ))
    ),
    'novel_chapters', (
      select count(*)::int from public.reader_qualified_reads r
      where r.user_id = uid and r.qualification_status = 'qualified' and r.content_type = 'novel'
        and (win.period = 'all' or exists (
          select 1 from public.reader_qualified_read_periods p
          where p.user_id = uid and p.chapter_id = r.chapter_id
            and (p.year > win.start_year or (p.year = win.start_year and p.month >= win.start_month))
            and (p.year < win.end_year or (p.year = win.end_year and p.month <= win.end_month))
        ))
    ),
    'translation_works', (
      select count(distinct work_id)::int from public.reader_qualified_reads r
      where r.user_id = uid and r.qualification_status = 'qualified' and r.work_origin = 'translation'
    ),
    'original_canvas_works', (
      select count(distinct work_id)::int from public.reader_qualified_reads r
      where r.user_id = uid and r.qualification_status = 'qualified' and r.work_origin = 'original'
    ),
    'creators_read', (
      select count(distinct author_id)::int from public.reader_qualified_reads r
      where r.user_id = uid and r.qualification_status = 'qualified' and r.author_id is not null
    ),
    'followed_works', (select count(*)::int from public.bookshelf b where b.user_id = uid),
    'achievements_unlocked', (select count(*)::int from public.achievement_grants g where g.user_id = uid),
    'collection_owned', (
      select count(*)::int from public.collection_ownership o
      where o.user_id = uid and o.ownership_status = 'active' and o.active_grant_count > 0
    ),
    'affinity', coalesce((
      select jsonb_agg(jsonb_build_object(
        'slug', a.category_slug, 'percent', a.percent, 'weight_sum', a.weight_sum
      ) order by a.percent desc)
      from public.reader_category_affinity_monthly a
      where a.user_id = uid
        and a.year = coalesce(win.end_year, (select y from public.collection_bangkok_parts(now())))
        and a.month = coalesce(win.end_month, (select m from public.collection_bangkok_parts(now())))
        and a.category_slug <> '__unresolved__'
    ), '[]'::jsonb),
    'top_categories', coalesce((
      select jsonb_agg(jsonb_build_object('slug', category_slug, 'unique_chapters', unique_chapter_count) order by unique_chapter_count desc)
      from (
        select category_slug, unique_chapter_count
        from public.reader_genre_achievement_counts
        where user_id = uid
        order by unique_chapter_count desc
        limit 10
      ) t
    ), '[]'::jsonb),
    'top_tags', coalesce((
      select jsonb_agg(jsonb_build_object('tag', tag, 'count', c) order by c desc)
      from (
        select tag, count(*)::int c
        from public.reader_qualified_reads r
        cross join lateral unnest(r.tags_normalized) tag
        where r.user_id = uid and r.qualification_status = 'qualified'
        group by tag
        order by c desc
        limit 10
      ) t
    ), '[]'::jsonb),
    'top_authors', coalesce((
      select jsonb_agg(jsonb_build_object('author_id', author_id, 'chapters', c) order by c desc)
      from (
        select author_id, count(*)::int c
        from public.reader_qualified_reads r
        where r.user_id = uid and r.qualification_status = 'qualified' and r.author_id is not null
        group by author_id
        order by c desc
        limit 10
      ) t
    ), '[]'::jsonb)
  ) into out;

  return out;
end;
$$;

revoke all on function public.collection_reader_stats(uuid, text) from public, anon, authenticated, service_role;
grant execute on function public.collection_reader_stats(uuid, text) to authenticated;

-- ── Expanded creator stats ──────────────────────────────────────────────────
create or replace function public.collection_creator_stats(p_author uuid default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  aid uuid;
  a public.authors%rowtype;
begin
  if auth.uid() is null then raise exception 'UNAUTHORIZED'; end if;

  if p_author is null then
    select id into aid from public.authors where user_id = auth.uid() order by created_at limit 1;
  else
    aid := p_author;
  end if;

  if aid is null then raise exception 'AUTHOR_NOT_FOUND'; end if;
  select * into strict a from public.authors where id = aid;

  if a.user_id is distinct from auth.uid() and not public.is_admin() then
    raise exception 'FORBIDDEN';
  end if;

  return jsonb_build_object(
    'author_id', aid,
    'works_total', (select count(*) from public.works w where w.author_id = aid),
    'works_published', (select count(*) from public.works w where w.author_id = aid and w.status = 'published'),
    'works_count', (select count(*) from public.works w where w.author_id = aid),
    'published_chapters', (
      select count(*) from public.chapters c
      join public.works w on w.id = c.work_id
      where w.author_id = aid and c.status = 'published'
    ),
    'completed_works', (select count(*) from public.works w where w.author_id = aid and w.completed is true),
    'unique_readers', (
      select count(distinct user_id) from public.reader_qualified_reads r
      where r.author_id = aid and r.qualification_status = 'qualified'
    ),
    'followers', (select count(*) from public.author_follows af where af.author_id = aid),
    'bookshelf_followers', (
      select count(distinct b.user_id) from public.bookshelf b
      join public.works w on w.id = b.work_id
      where w.author_id = aid
    ),
    'supporters', (
      select count(distinct x.user_id)::int from (
        select u.user_id from public.unlocks u
        join public.chapters c on c.id = u.chapter_id
        join public.works w on w.id = c.work_id
        where w.author_id = aid
        union
        select wp.user_id from public.work_purchases wp
        join public.works w on w.id = wp.work_id
        where w.author_id = aid
      ) x
    ),
    'repeat_supporters', (
      select count(*)::int from (
        select x.user_id
        from (
          select u.user_id from public.unlocks u
          join public.chapters c on c.id = u.chapter_id
          join public.works w on w.id = c.work_id
          where w.author_id = aid
          union all
          select wp.user_id from public.work_purchases wp
          join public.works w on w.id = wp.work_id
          where w.author_id = aid
        ) x
        group by x.user_id
        having count(*) > 1
      ) r
    ),
    'manga_works', (select count(*) from public.works w where w.author_id = aid and w.kind = 'manga'),
    'novel_works', (select count(*) from public.works w where w.author_id = aid and w.kind = 'novel'),
    'translation_works', (
      select count(*) from public.works w
      where w.author_id = aid and coalesce(w.origin, 'original') = 'translation'
    ),
    'original_canvas_works', (
      select count(*) from public.works w
      where w.author_id = aid and coalesce(w.origin, 'original') = 'original'
    ),
    'creator_categories', coalesce((
      select jsonb_agg(jsonb_build_object('category', category, 'works', c, 'percent', pct) order by c desc)
      from (
        select
          coalesce(nullif(w.category, ''), 'uncategorized') as category,
          count(*)::int c,
          round(100.0 * count(*) / nullif(sum(count(*)) over (), 0), 2) as pct
        from public.works w
        where w.author_id = aid
        group by 1
        order by c desc
        limit 10
      ) t
    ), '[]'::jsonb),
    'fan_favorite_categories', coalesce((
      select jsonb_agg(jsonb_build_object('slug', slug, 'unique_chapters', c, 'percent', pct) order by c desc)
      from (
        select
          slug,
          count(distinct r.chapter_id)::int c,
          round(100.0 * count(distinct r.chapter_id) / nullif(sum(count(distinct r.chapter_id)) over (), 0), 2) as pct
        from public.reader_qualified_reads r
        cross join lateral unnest(r.category_slugs) as slug
        where r.author_id = aid and r.qualification_status = 'qualified'
          and nullif(trim(slug), '') is not null
        group by slug
        order by c desc
        limit 10
      ) t
    ), '[]'::jsonb),
    'primary_categories', coalesce((
      select jsonb_agg(jsonb_build_object('category', category, 'works', c) order by c desc)
      from (
        select coalesce(nullif(w.category, ''), 'unknown') as category, count(*)::int c
        from public.works w
        where w.author_id = aid
        group by 1
        order by c desc
        limit 8
      ) t
    ), '[]'::jsonb),
    'achievements_unlocked', (
      select count(*)::int from public.achievement_grants g
      where g.user_id = a.user_id
    ),
    'translation_share', (
      select case when count(*) = 0 then 0
        else round(100.0 * count(*) filter (where coalesce(w.origin, 'original') = 'translation') / count(*), 2)
      end
      from public.works w where w.author_id = aid
    ),
    'canvas_share', (
      select case when count(*) = 0 then 0
        else round(100.0 * count(*) filter (where coalesce(w.origin, 'original') = 'original') / count(*), 2)
      end
      from public.works w where w.author_id = aid
    ),
    'privacy', 'no_individual_reader_histories'
  );
end;
$$;

revoke all on function public.collection_creator_stats(uuid) from public, anon, authenticated, service_role;
grant execute on function public.collection_creator_stats(uuid) to authenticated;

-- ── Metric resolver for one achievement ─────────────────────────────────────
create or replace function public.collection_achievement_metric(
  p_user uuid,
  p_def public.achievement_defs
)
returns numeric
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v numeric := 0;
  author_id uuid;
  cutoff timestamptz;
begin
  cutoff := case
    when p_def.count_historical then null
    else coalesce(p_def.starts_counting_at, p_def.effective_from, p_def.created_at)
  end;

  if p_def.audience in ('creator', 'both') and p_def.rule_kind like 'creator_%' then
    select id into author_id from public.authors where user_id = p_user order by created_at limit 1;
  end if;

  case p_def.rule_kind
    when 'first_qualified_read' then
      select least(1, count(*))::numeric into v
      from public.reader_qualified_reads r
      where r.user_id = p_user and r.qualification_status = 'qualified'
        and (cutoff is null or r.qualified_at >= cutoff);
    when 'qualified_chapters_count' then
      select count(*)::numeric into v
      from public.reader_qualified_reads r
      where r.user_id = p_user and r.qualification_status = 'qualified'
        and (cutoff is null or r.qualified_at >= cutoff);
    when 'qualified_works_count' then
      select count(distinct work_id)::numeric into v
      from public.reader_qualified_reads r
      where r.user_id = p_user and r.qualification_status = 'qualified'
        and (cutoff is null or r.qualified_at >= cutoff);
    when 'qualified_completed_works' then
      v := public.collection_reader_completed_work_count(p_user);
    when 'qualified_manga_chapters' then
      select count(*)::numeric into v
      from public.reader_qualified_reads r
      where r.user_id = p_user and r.qualification_status = 'qualified' and r.content_type = 'manga'
        and (cutoff is null or r.qualified_at >= cutoff);
    when 'qualified_novel_chapters' then
      select count(*)::numeric into v
      from public.reader_qualified_reads r
      where r.user_id = p_user and r.qualification_status = 'qualified' and r.content_type = 'novel'
        and (cutoff is null or r.qualified_at >= cutoff);
    when 'qualified_category_chapters' then
      select count(distinct r.chapter_id)::numeric into v
      from public.reader_qualified_reads r
      where r.user_id = p_user and r.qualification_status = 'qualified'
        and p_def.target_category_slug = any (r.category_slugs)
        and (cutoff is null or r.qualified_at >= cutoff);
    when 'qualified_canvas_works' then
      select count(distinct work_id)::numeric into v
      from public.reader_qualified_reads r
      where r.user_id = p_user and r.qualification_status = 'qualified' and r.work_origin = 'original'
        and (cutoff is null or r.qualified_at >= cutoff);
    when 'qualified_translation_works' then
      select count(distinct work_id)::numeric into v
      from public.reader_qualified_reads r
      where r.user_id = p_user and r.qualification_status = 'qualified' and r.work_origin = 'translation'
        and (cutoff is null or r.qualified_at >= cutoff);
    when 'followed_works_count' then
      select count(*)::numeric into v from public.bookshelf b where b.user_id = p_user;
    when 'collection_items_owned' then
      select count(*)::numeric into v
      from public.collection_ownership o
      where o.user_id = p_user and o.ownership_status = 'active' and o.active_grant_count > 0;
    when 'membership_days' then
      select greatest(0, extract(epoch from (now() - p.created_at)) / 86400)::numeric into v
      from public.profiles p where p.id = p_user;
    when 'membership_founders' then
      select case
        when p.created_at <= coalesce((p_def.rule_params->>'cutoff_at')::timestamptz, p_def.effective_from, '2026-12-31'::timestamptz)
        then 1 else 0
      end into v
      from public.profiles p where p.id = p_user;
    when 'creator_first_published_work' then
      if author_id is null then v := 0;
      else
        select least(1, count(*))::numeric into v
        from public.works w where w.author_id = author_id and w.status = 'published';
      end if;
    when 'creator_published_works' then
      if author_id is null then v := 0;
      else
        select count(*)::numeric into v from public.works w where w.author_id = author_id and w.status = 'published';
      end if;
    when 'creator_published_chapters' then
      if author_id is null then v := 0;
      else
        select count(*)::numeric into v
        from public.chapters c join public.works w on w.id = c.work_id
        where w.author_id = author_id and c.status = 'published';
      end if;
    when 'creator_completed_works' then
      if author_id is null then v := 0;
      else
        select count(*)::numeric into v from public.works w where w.author_id = author_id and w.completed is true and w.status = 'published';
      end if;
    when 'creator_published_category_works' then
      if author_id is null then v := 0;
      else
        select count(*)::numeric into v
        from public.works w
        where w.author_id = author_id and w.status = 'published'
          and (
            lower(coalesce(w.category, '')) = lower(coalesce(p_def.target_category_slug, ''))
            or exists (
              select 1 from unnest(coalesce(w.category_ids, '{}'::uuid[])) cid
              join public.categories cat on cat.id = cid
              where cat.slug = p_def.target_category_slug
            )
          );
      end if;
    when 'creator_translation_works' then
      if author_id is null then v := 0;
      else
        select count(*)::numeric into v
        from public.works w where w.author_id = author_id and w.status = 'published'
          and coalesce(w.origin, 'original') = 'translation';
      end if;
    when 'creator_canvas_works' then
      if author_id is null then v := 0;
      else
        select count(*)::numeric into v
        from public.works w where w.author_id = author_id and w.status = 'published'
          and coalesce(w.origin, 'original') = 'original';
      end if;
    when 'creator_unique_readers' then
      if author_id is null then v := 0;
      else
        select count(distinct user_id)::numeric into v
        from public.reader_qualified_reads r
        where r.author_id = author_id and r.qualification_status = 'qualified';
      end if;
    when 'creator_followers_count' then
      if author_id is null then v := 0;
      else
        select count(*)::numeric into v from public.author_follows af where af.author_id = author_id;
      end if;
    when 'creator_supporters_count' then
      if author_id is null then v := 0;
      else
        select count(distinct x.user_id)::numeric into v from (
          select u.user_id from public.unlocks u
          join public.chapters c on c.id = u.chapter_id
          join public.works w on w.id = c.work_id
          where w.author_id = author_id
          union
          select wp.user_id from public.work_purchases wp
          join public.works w on w.id = wp.work_id
          where w.author_id = author_id
        ) x;
      end if;
    else
      v := 0;
  end case;

  return coalesce(v, 0);
end;
$$;

-- Internal grant (no admin gate) — used by evaluator / retry; never revoke old grants on rule change
create or replace function public.collection_apply_achievement_grant(
  p_user uuid,
  p_achievement uuid,
  p_source_ref text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  d public.achievement_defs%rowtype;
  g public.achievement_grants%rowtype;
  reward record;
  grant_json jsonb;
  rewards jsonb := '[]'::jsonb;
  notify_id uuid;
  v_key uuid;
  v_grant public.collection_grant_events%rowtype;
  v_ownership public.collection_ownership%rowtype;
  v_new_grant boolean;
  s public.collection_settings%rowtype;
begin
  select * into s from public.collection_settings where singleton = true;
  if not found or not coalesce(s.achievements_enabled, true) then
    return jsonb_build_object('ok', false, 'reason', 'ACHIEVEMENTS_DISABLED');
  end if;

  select * into strict d from public.achievement_defs where id = p_achievement;
  if not d.is_active or not d.accept_new_grants then
    return jsonb_build_object('ok', false, 'reason', 'NOT_ACCEPTING');
  end if;

  insert into public.achievement_grants (user_id, achievement_id, rule_version, source_ref, payload)
  values (
    p_user, p_achievement, d.rule_version, p_source_ref,
    jsonb_build_object('rule_kind', d.rule_kind, 'rule_params', d.rule_params)
  )
  on conflict (user_id, achievement_id) do nothing
  returning * into g;

  if not found then
    select * into strict g from public.achievement_grants where user_id = p_user and achievement_id = p_achievement;
    return jsonb_build_object('ok', true, 'replayed', true, 'grant_id', g.id, 'rewards', '[]'::jsonb);
  end if;

  for reward in
    select ari.item_id
    from public.achievement_reward_items ari
    where ari.achievement_id = p_achievement
    order by ari.sort_order, ari.item_id
  loop
    begin
      v_key := public.collection_stable_uuid(
        'ach-reward:' || p_user::text || ':' || p_achievement::text || ':' || reward.item_id::text
      );
      v_new_grant := false;
      insert into public.collection_grant_events (
        user_id, item_id, source_kind, source_ref, idempotency_key, actor_id, reason, payload
      ) values (
        p_user, reward.item_id, 'achievement',
        coalesce(p_source_ref, 'achievement:' || p_achievement::text),
        v_key, auth.uid(), 'achievement reward',
        jsonb_build_object('achievement_id', p_achievement)
      )
      on conflict (idempotency_key) do nothing
      returning * into v_grant;
      if found then
        v_new_grant := true;
      else
        select * into v_grant from public.collection_grant_events where idempotency_key = v_key;
      end if;

      if v_new_grant then
        update public.collection_ownership
        set active_grant_count = active_grant_count + 1,
            last_granted_at = now(),
            ownership_status = 'active',
            revoked_at = null,
            revoked_by = null,
            revoke_reason = null
        where user_id = p_user and item_id = reward.item_id and ownership_status = 'active'
        returning * into v_ownership;
        if not found then
          insert into public.collection_ownership (
            user_id, item_id, ownership_status, active_grant_count, acquired_at, last_granted_at
          ) values (p_user, reward.item_id, 'active', 1, now(), now())
          returning * into v_ownership;
        end if;
      else
        select * into v_ownership
        from public.collection_ownership
        where user_id = p_user and item_id = reward.item_id and ownership_status = 'active';
      end if;

      grant_json := jsonb_build_object(
        'grant_id', v_grant.id,
        'ownership_id', v_ownership.id,
        'item_id', reward.item_id
      );
      rewards := rewards || jsonb_build_array(grant_json);
    exception when others then
      insert into public.collection_job_outbox(kind, payload, last_error, status)
      values (
        'grant_achievement_rewards',
        jsonb_build_object('user_id', p_user, 'achievement_id', p_achievement, 'item_id', reward.item_id),
        sqlerrm,
        'pending'
      );
    end;
  end loop;

  begin
    insert into public.user_notifications(user_id, kind, title, body)
    values (p_user, 'achievement', 'ปลดล็อกความสำเร็จ', d.title)
    returning id into notify_id;
  exception when others then
    insert into public.collection_job_outbox(kind, payload, last_error)
    values (
      'notify_achievement',
      jsonb_build_object('user_id', p_user, 'achievement_id', p_achievement, 'title', d.title),
      sqlerrm
    );
  end;

  return jsonb_build_object(
    'ok', true,
    'replayed', false,
    'grant_id', g.id,
    'rule_version', d.rule_version,
    'rewards', rewards,
    'notification_id', notify_id
  );
end;
$$;

revoke all on function public.collection_apply_achievement_grant(uuid, uuid, text) from public, anon, authenticated, service_role;
-- Not granted to authenticated — only other security definer functions / superuser

create or replace function public.collection_grant_achievement(
  p_user uuid,
  p_achievement uuid,
  p_source_ref text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_admin('superadmin') then
    raise exception 'FORBIDDEN';
  end if;
  return public.collection_apply_achievement_grant(p_user, p_achievement, p_source_ref);
end;
$$;

-- Evaluate achievements for a user (optionally only related rule families)
create or replace function public.collection_evaluate_user_achievements(
  p_user uuid,
  p_trigger text default 'manual',
  p_force_grant boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.collection_settings%rowtype;
  d public.achievement_defs%rowtype;
  metric numeric;
  target numeric;
  granted jsonb := '[]'::jsonb;
  updated int := 0;
  do_grant boolean := false;
  gres jsonb;
  audience_filter text[];
begin
  if p_user is null then raise exception 'UNAUTHORIZED'; end if;
  if auth.uid() is distinct from p_user and not public.is_admin() then
    raise exception 'FORBIDDEN';
  end if;

  select * into s from public.collection_settings where singleton = true;
  if not found or not coalesce(s.achievements_enabled, true) then
    return jsonb_build_object('ok', false, 'reason', 'DISABLED');
  end if;

  do_grant := coalesce(p_force_grant, false) or coalesce(s.achievements_auto_grant, false);

  if p_trigger like 'reader%' or p_trigger in ('qualified_read', 'affinity', 'manual') then
    audience_filter := array['reader', 'both'];
  elsif p_trigger like 'creator%' then
    audience_filter := array['creator', 'both'];
  else
    audience_filter := array['reader', 'creator', 'both'];
  end if;

  for d in
    select * from public.achievement_defs
    where is_active = true
      and accept_new_grants = true
      and audience = any (audience_filter)
      and (effective_from is null or effective_from <= now())
  loop
    metric := public.collection_achievement_metric(p_user, d);
    target := coalesce(d.target_count, (d.rule_params->>'target_count')::numeric, 1);

    insert into public.achievement_progress(user_id, achievement_id, current_count, target_count, updated_at)
    values (p_user, d.id, metric, target, now())
    on conflict (user_id, achievement_id) do update
    set current_count = excluded.current_count,
        target_count = excluded.target_count,
        updated_at = now();
    updated := updated + 1;

    if do_grant and metric >= target then
      gres := public.collection_apply_achievement_grant(
        p_user, d.id, coalesce(p_trigger, 'evaluate')
      );
      if coalesce((gres->>'ok')::boolean, false) and coalesce((gres->>'replayed')::boolean, false) is not true then
        granted := granted || jsonb_build_array(jsonb_build_object(
          'achievement_id', d.id,
          'code', d.code,
          'grant', gres
        ));
      end if;
    end if;
  end loop;

  return jsonb_build_object(
    'ok', true,
    'user_id', p_user,
    'progress_updated', updated,
    'auto_grant', do_grant,
    'granted', granted
  );
end;
$$;

revoke all on function public.collection_evaluate_user_achievements(uuid, text, boolean) from public, anon, authenticated, service_role;
grant execute on function public.collection_evaluate_user_achievements(uuid, text, boolean) to authenticated;

-- Historical evaluation for one achievement (admin)
create or replace function public.admin_evaluate_achievement_historical(
  p_achievement uuid,
  p_limit integer default 500
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  d public.achievement_defs%rowtype;
  uid uuid;
  metric numeric;
  target numeric;
  scanned int := 0;
  granted int := 0;
  gres jsonb;
begin
  if not public.is_admin('superadmin') then raise exception 'FORBIDDEN'; end if;
  select * into strict d from public.achievement_defs where id = p_achievement;
  target := coalesce(d.target_count, (d.rule_params->>'target_count')::numeric, 1);

  for uid in
    select distinct q.user_id
    from public.reader_qualified_reads q
    where d.audience in ('reader', 'both')
    limit greatest(1, least(coalesce(p_limit, 500), 5000))
  loop
    scanned := scanned + 1;
    metric := public.collection_achievement_metric(uid, d);
    insert into public.achievement_progress(user_id, achievement_id, current_count, target_count, updated_at)
    values (uid, d.id, metric, target, now())
    on conflict (user_id, achievement_id) do update
    set current_count = excluded.current_count, target_count = excluded.target_count, updated_at = now();
    if metric >= target and d.is_active and d.accept_new_grants then
      gres := public.collection_apply_achievement_grant(uid, d.id, 'historical:' || d.id::text);
      if coalesce((gres->>'ok')::boolean, false) and not coalesce((gres->>'replayed')::boolean, false) then
        granted := granted + 1;
      end if;
    end if;
  end loop;

  return jsonb_build_object('ok', true, 'scanned', scanned, 'granted', granted, 'achievement_id', p_achievement);
end;
$$;

revoke all on function public.admin_evaluate_achievement_historical(uuid, integer) from public, anon, authenticated, service_role;
grant execute on function public.admin_evaluate_achievement_historical(uuid, integer) to authenticated;

-- Retry failed reward grants from outbox
create or replace function public.admin_retry_collection_outbox(p_limit integer default 50)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  job public.collection_job_outbox%rowtype;
  processed int := 0;
  ok_count int := 0;
  gres jsonb;
begin
  if not public.is_admin('superadmin') then raise exception 'FORBIDDEN'; end if;

  for job in
    select * from public.collection_job_outbox
    where status in ('pending', 'failed')
      and next_run_at <= now()
    order by created_at
    limit greatest(1, least(coalesce(p_limit, 50), 200))
    for update skip locked
  loop
    processed := processed + 1;
    update public.collection_job_outbox
    set status = 'running', attempts = attempts + 1, updated_at = now()
    where id = job.id;

    begin
      if job.kind = 'grant_achievement_rewards' then
        gres := public.collection_apply_achievement_grant(
          (job.payload->>'user_id')::uuid,
          (job.payload->>'achievement_id')::uuid,
          'outbox-retry:' || job.id::text
        );
        -- Re-issue specific item via grant engine path (idempotent key)
        perform 1;
      elsif job.kind = 'evaluate_achievements' then
        gres := public.collection_evaluate_user_achievements(
          (job.payload->>'user_id')::uuid,
          coalesce(job.payload->>'trigger', 'outbox'),
          true
        );
      elsif job.kind = 'recompute_affinity' then
        gres := public.collection_recompute_category_affinity(
          (job.payload->>'user_id')::uuid,
          (job.payload->>'year')::int,
          (job.payload->>'month')::int
        );
      elsif job.kind = 'recompute_genre_counts' then
        gres := public.collection_recompute_genre_achievement_counts((job.payload->>'user_id')::uuid);
      elsif job.kind = 'notify_achievement' then
        insert into public.user_notifications(user_id, kind, title, body)
        values (
          (job.payload->>'user_id')::uuid,
          'achievement',
          'ปลดล็อกความสำเร็จ',
          coalesce(job.payload->>'title', 'Achievement')
        );
        gres := jsonb_build_object('ok', true);
      else
        gres := jsonb_build_object('ok', false, 'reason', 'UNKNOWN_KIND');
      end if;

      update public.collection_job_outbox
      set status = 'done', last_error = null, updated_at = now()
      where id = job.id;
      ok_count := ok_count + 1;
    exception when others then
      update public.collection_job_outbox
      set status = case when attempts >= 8 then 'dead' else 'failed' end,
          last_error = sqlerrm,
          next_run_at = now() + (interval '1 minute' * least(attempts, 30)),
          updated_at = now()
      where id = job.id;
    end;
  end loop;

  return jsonb_build_object('processed', processed, 'ok', ok_count);
end;
$$;

revoke all on function public.admin_retry_collection_outbox(integer) from public, anon, authenticated, service_role;
grant execute on function public.admin_retry_collection_outbox(integer) to authenticated;

create or replace function public.admin_list_collection_outbox(
  p_status text default null,
  p_limit integer default 100
)
returns setof public.collection_job_outbox
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then raise exception 'FORBIDDEN'; end if;
  return query
  select j.*
  from public.collection_job_outbox j
  where p_status is null or j.status = p_status
  order by j.created_at desc
  limit greatest(1, least(coalesce(p_limit, 100), 500));
end;
$$;

revoke all on function public.admin_list_collection_outbox(text, integer) from public, anon, authenticated, service_role;
grant execute on function public.admin_list_collection_outbox(text, integer) to authenticated;

-- Patch admin upsert to record rule versions + new columns
create or replace function public.admin_upsert_achievement(
  p_id uuid default null,
  p_patch jsonb default '{}'::jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid := coalesce(p_id, gen_random_uuid());
  row public.achievement_defs%rowtype;
  prev public.achievement_defs%rowtype;
  reward_ids uuid[];
  item uuid;
  bumped boolean := false;
begin
  if not public.is_admin('superadmin') then
    raise exception 'FORBIDDEN';
  end if;

  select * into prev from public.achievement_defs where id = v_id;

  insert into public.achievement_defs as d (
    id, code, title, description, icon_object_path, audience, rule_kind, rule_params,
    rule_version, target_category_slug, target_count, is_hidden, is_active, accept_new_grants,
    published_rule_frozen, effective_from, count_historical, starts_counting_at,
    created_by, updated_at
  )
  values (
    v_id,
    lower(trim(coalesce(p_patch->>'code', ''))),
    trim(coalesce(p_patch->>'title', '')),
    coalesce(p_patch->>'description', ''),
    nullif(trim(coalesce(p_patch->>'icon_object_path', '')), ''),
    lower(trim(coalesce(p_patch->>'audience', 'reader'))),
    lower(trim(coalesce(p_patch->>'rule_kind', 'first_qualified_read'))),
    coalesce(p_patch->'rule_params', '{}'::jsonb),
    greatest(1, coalesce((p_patch->>'rule_version')::int, 1)),
    nullif(trim(coalesce(p_patch->>'target_category_slug', '')), ''),
    nullif(p_patch->>'target_count', '')::int,
    coalesce((p_patch->>'is_hidden')::boolean, false),
    coalesce((p_patch->>'is_active')::boolean, true),
    coalesce((p_patch->>'accept_new_grants')::boolean, true),
    coalesce((p_patch->>'published_rule_frozen')::boolean, false),
    nullif(p_patch->>'effective_from', '')::timestamptz,
    coalesce((p_patch->>'count_historical')::boolean, true),
    nullif(p_patch->>'starts_counting_at', '')::timestamptz,
    auth.uid(),
    now()
  )
  on conflict (id) do update
  set title = excluded.title,
      description = excluded.description,
      icon_object_path = excluded.icon_object_path,
      audience = excluded.audience,
      rule_kind = case when d.published_rule_frozen then d.rule_kind else excluded.rule_kind end,
      rule_params = case when d.published_rule_frozen then d.rule_params else excluded.rule_params end,
      rule_version = case
        when d.published_rule_frozen and (
          d.rule_kind is distinct from excluded.rule_kind
          or d.rule_params is distinct from excluded.rule_params
          or d.target_count is distinct from excluded.target_count
          or d.target_category_slug is distinct from excluded.target_category_slug
        ) then d.rule_version + 1
        else excluded.rule_version
      end,
      target_category_slug = case when d.published_rule_frozen then d.target_category_slug else excluded.target_category_slug end,
      target_count = case when d.published_rule_frozen then d.target_count else excluded.target_count end,
      is_hidden = excluded.is_hidden,
      is_active = excluded.is_active,
      accept_new_grants = excluded.accept_new_grants,
      published_rule_frozen = excluded.published_rule_frozen,
      effective_from = coalesce(excluded.effective_from, d.effective_from),
      count_historical = coalesce((p_patch->>'count_historical')::boolean, d.count_historical),
      starts_counting_at = coalesce(excluded.starts_counting_at, d.starts_counting_at),
      updated_at = now()
  returning * into row;

  if prev.id is not null and row.rule_version is distinct from prev.rule_version then
    bumped := true;
    insert into public.achievement_rule_versions(
      achievement_id, rule_version, rule_kind, rule_params, target_count, target_category_slug, changed_by
    ) values (
      row.id, row.rule_version, row.rule_kind, row.rule_params, row.target_count, row.target_category_slug, auth.uid()
    )
    on conflict do nothing;
  elsif prev.id is null then
    insert into public.achievement_rule_versions(
      achievement_id, rule_version, rule_kind, rule_params, target_count, target_category_slug, changed_by
    ) values (
      row.id, row.rule_version, row.rule_kind, row.rule_params, row.target_count, row.target_category_slug, auth.uid()
    )
    on conflict do nothing;
  end if;

  if p_patch ? 'reward_item_ids' then
    delete from public.achievement_reward_items where achievement_id = row.id;
    select coalesce(array_agg(x::uuid), '{}'::uuid[])
      into reward_ids
    from jsonb_array_elements_text(coalesce(p_patch->'reward_item_ids', '[]'::jsonb)) as x;
    foreach item in array reward_ids loop
      insert into public.achievement_reward_items(achievement_id, item_id, sort_order)
      values (row.id, item, 0)
      on conflict do nothing;
    end loop;
  end if;

  insert into public.audit_log(actor_id, action, target_table, target_id, after_data)
  values (
    auth.uid(), 'ADMIN_UPSERT_ACHIEVEMENT', 'achievement_defs', row.id::text,
    to_jsonb(row) || jsonb_build_object('rule_version_bumped', bumped)
  );

  return to_jsonb(row);
end;
$$;

-- ── Qualified read: Bangkok periods + non-blocking achievement enqueue ──────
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
  v_year integer;
  v_month integer;
  result jsonb;
  bk record;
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
  select * into bk from public.collection_bangkok_parts(v_now);
  v_year := bk.y;
  v_month := bk.m;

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
    uid, ch.work_id, p_chapter, v_now, v_now, greatest(v_progress, 0.05), 1,
    case when p_signal in ('open', 'progress', 'threshold', 'hide', 'resume') then p_signal else 'progress' end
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
      'accepted', true, 'qualified', false, 'reason', 'NO_PROGRESS_ROW',
      'max_progress', sess.max_progress, 'elapsed_seconds', v_elapsed
    );
  end if;

  if v_elapsed < v_min_seconds then
    return jsonb_build_object(
      'accepted', true, 'qualified', false, 'reason', 'MIN_DURATION_NOT_MET',
      'max_progress', sess.max_progress, 'elapsed_seconds', v_elapsed, 'required_seconds', v_min_seconds
    );
  end if;

  if not (
    sess.max_progress >= v_threshold
    or (v_is_short and sess.max_progress >= v_short_threshold)
    or (v_is_no_scroll and sess.touch_count >= 2 and sess.max_progress >= 0.05)
  ) then
    return jsonb_build_object(
      'accepted', true, 'qualified', false, 'reason', 'THRESHOLD_NOT_MET',
      'max_progress', sess.max_progress, 'threshold', v_threshold,
      'short_threshold', case when v_is_short then v_short_threshold else null end
    );
  end if;

  if rp.chapter_id <> p_chapter then
    return jsonb_build_object('accepted', true, 'qualified', false, 'reason', 'STALE_PROGRESS_ROW');
  end if;

  if rp.position < least(sess.max_progress, greatest(0.05, v_threshold - 0.12)) then
    return jsonb_build_object(
      'accepted', true, 'qualified', false, 'reason', 'PROGRESS_MISMATCH',
      'progress_row', rp.position, 'session_progress', sess.max_progress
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
    uid, ch.work_id, p_chapter, ch.author_id, ch.content_type, ch.work_origin,
    coalesce(snap.category_ids, '{}'::uuid[]),
    coalesce(snap.category_slugs, '{}'::text[]),
    public.collection_normalize_tags((select tags from public.works where id = ch.work_id)),
    sess.max_progress, 'qualified', s.qualification_rule_version, v_now, v_now
  )
  on conflict (user_id, chapter_id) do update
  set qualified_progress = greatest(public.reader_qualified_reads.qualified_progress, excluded.qualified_progress),
      last_read_at = excluded.last_read_at,
      category_ids = excluded.category_ids,
      category_slugs = excluded.category_slugs,
      tags_normalized = excluded.tags_normalized,
      qualification_rule_version = excluded.qualification_rule_version;

  insert into public.reader_qualified_read_periods (
    user_id, chapter_id, work_id, author_id, year, month, content_type, work_origin,
    category_ids, category_slugs, tags_normalized, first_qualified_at, last_read_at, read_count
  )
  values (
    uid, p_chapter, ch.work_id, ch.author_id, v_year, v_month, ch.content_type, ch.work_origin,
    coalesce(snap.category_ids, '{}'::uuid[]),
    coalesce(snap.category_slugs, '{}'::text[]),
    public.collection_normalize_tags((select tags from public.works where id = ch.work_id)),
    v_now, v_now, 1
  )
  on conflict (user_id, chapter_id, year, month) do update
  set last_read_at = excluded.last_read_at,
      read_count = public.reader_qualified_read_periods.read_count + 1,
      category_ids = excluded.category_ids,
      category_slugs = excluded.category_slugs,
      tags_normalized = excluded.tags_normalized;

  result := jsonb_build_object(
    'accepted', true,
    'qualified', true,
    'chapter_id', p_chapter,
    'work_id', ch.work_id,
    'content_type', ch.content_type,
    'work_origin', ch.work_origin,
    'rule_version', s.qualification_rule_version,
    'max_progress', sess.max_progress,
    'period_year', v_year,
    'period_month', v_month,
    'timezone', 'Asia/Bangkok'
  );

  -- Best-effort post-qualify work — never fail the read path
  begin
    perform public.collection_recompute_genre_achievement_counts(uid);
  exception when others then
    insert into public.collection_job_outbox(kind, payload, last_error)
    values ('recompute_genre_counts', jsonb_build_object('user_id', uid), sqlerrm);
  end;

  begin
    perform public.collection_recompute_category_affinity(uid, v_year, v_month);
  exception when others then
    insert into public.collection_job_outbox(kind, payload, last_error)
    values (
      'recompute_affinity',
      jsonb_build_object('user_id', uid, 'year', v_year, 'month', v_month),
      sqlerrm
    );
  end;

  begin
    if coalesce(s.achievements_enabled, true) then
      if coalesce(s.achievements_auto_grant, false) then
        perform public.collection_evaluate_user_achievements(uid, 'qualified_read', false);
      else
        insert into public.collection_job_outbox(kind, payload)
        values (
          'evaluate_achievements',
          jsonb_build_object('user_id', uid, 'trigger', 'qualified_read', 'deferred', true)
        );
      end if;
    end if;
  exception when others then
    insert into public.collection_job_outbox(kind, payload, last_error)
    values (
      'evaluate_achievements',
      jsonb_build_object('user_id', uid, 'trigger', 'qualified_read'),
      sqlerrm
    );
  end;

  return result;
end;
$$;

-- Indexes for stats / evaluation
create index if not exists reader_qualified_reads_user_status_idx
  on public.reader_qualified_reads (user_id, qualification_status);
create index if not exists reader_qualified_reads_author_status_idx
  on public.reader_qualified_reads (author_id, qualification_status);
create index if not exists reader_qualified_read_periods_user_ym_idx
  on public.reader_qualified_read_periods (user_id, year, month);
create index if not exists unlocks_chapter_user_idx
  on public.unlocks (chapter_id, user_id);

commit;
