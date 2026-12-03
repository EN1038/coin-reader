begin;

-- Phase 2 final hardening: outbox worker primitives, non-read achievement triggers,
-- stats accuracy (yearly unique / reread metrics / paid supporters), asset validation registry.
-- Additive. No finance/auth logic changes.

-- ── Outbox hardening ────────────────────────────────────────────────────────
alter table public.collection_job_outbox
  add column if not exists dedupe_key text,
  add column if not exists claimed_by text,
  add column if not exists claimed_at timestamptz,
  add column if not exists finished_at timestamptz;

create unique index if not exists collection_job_outbox_dedupe_pending_uidx
  on public.collection_job_outbox (dedupe_key)
  where dedupe_key is not null and status in ('pending', 'running', 'failed');

create or replace function public.collection_enqueue_job(
  p_kind text,
  p_payload jsonb,
  p_dedupe_key text default null,
  p_delay_seconds integer default 0
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  if p_dedupe_key is not null then
    select id into v_id
    from public.collection_job_outbox
    where dedupe_key = p_dedupe_key
      and status in ('pending', 'running', 'failed')
    limit 1;
    if v_id is not null then
      update public.collection_job_outbox
      set payload = coalesce(p_payload, payload),
          next_run_at = least(next_run_at, now() + make_interval(secs => greatest(coalesce(p_delay_seconds, 0), 0))),
          updated_at = now()
      where id = v_id;
      return v_id;
    end if;
  end if;

  insert into public.collection_job_outbox(kind, payload, dedupe_key, next_run_at, status)
  values (
    p_kind,
    coalesce(p_payload, '{}'::jsonb),
    p_dedupe_key,
    now() + make_interval(secs => greatest(coalesce(p_delay_seconds, 0), 0)),
    'pending'
  )
  returning id into v_id;
  return v_id;
end;
$$;

revoke all on function public.collection_enqueue_job(text, jsonb, text, integer) from public, anon, authenticated, service_role;
grant execute on function public.collection_enqueue_job(text, jsonb, text, integer) to authenticated, service_role;

create or replace function public.collection_process_outbox(
  p_limit integer default 50,
  p_worker text default 'rpc'
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  job public.collection_job_outbox%rowtype;
  processed int := 0;
  ok_count int := 0;
  dead_count int := 0;
  gres jsonb;
  backoff_secs int;
begin
  -- service_role (auth.uid null + role) or superadmin
  if auth.uid() is not null and not public.is_admin('superadmin') then
    raise exception 'FORBIDDEN';
  end if;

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
    set status = 'running',
        attempts = attempts + 1,
        claimed_by = left(coalesce(p_worker, 'rpc'), 120),
        claimed_at = now(),
        updated_at = now()
    where id = job.id;

    begin
      if job.kind = 'grant_achievement_rewards' then
        gres := public.collection_apply_achievement_grant(
          (job.payload->>'user_id')::uuid,
          (job.payload->>'achievement_id')::uuid,
          'outbox-retry:' || job.id::text
        );
      elsif job.kind = 'evaluate_achievements' then
        -- force grant when processing deferred evaluate while auto_grant may still be on/off:
        -- honor settings flag unless payload.force = true
        gres := public.collection_evaluate_user_achievements(
          (job.payload->>'user_id')::uuid,
          coalesce(job.payload->>'trigger', 'outbox'),
          coalesce((job.payload->>'force')::boolean, false)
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
          coalesce(job.payload->>'title', 'ปลดล็อกความสำเร็จ'),
          coalesce(job.payload->>'body', job.payload->>'title', 'Achievement')
        );
        gres := jsonb_build_object('ok', true);
      elsif job.kind = 'evaluate_creator_rewards' then
        -- Phase 3 hook (no-op until 0091 installs handler)
        gres := jsonb_build_object('ok', true, 'deferred', true);
      else
        raise exception 'UNKNOWN_KIND:%', job.kind;
      end if;

      update public.collection_job_outbox
      set status = 'done',
          last_error = null,
          finished_at = now(),
          updated_at = now()
      where id = job.id;
      ok_count := ok_count + 1;
    exception when others then
      backoff_secs := least(3600, (2 ^ least(job.attempts, 10)) * 15);
      if job.attempts + 1 >= 8 then
        update public.collection_job_outbox
        set status = 'dead',
            last_error = sqlerrm,
            finished_at = now(),
            updated_at = now()
        where id = job.id;
        dead_count := dead_count + 1;
      else
        update public.collection_job_outbox
        set status = 'failed',
            last_error = sqlerrm,
            next_run_at = now() + make_interval(secs => backoff_secs),
            updated_at = now()
        where id = job.id;
      end if;
    end;
  end loop;

  return jsonb_build_object(
    'processed', processed,
    'ok', ok_count,
    'dead', dead_count,
    'worker', coalesce(p_worker, 'rpc')
  );
end;
$$;

revoke all on function public.collection_process_outbox(integer, text) from public, anon, authenticated, service_role;
grant execute on function public.collection_process_outbox(integer, text) to service_role;
-- Admin wrapper keeps prior name
create or replace function public.admin_retry_collection_outbox(p_limit integer default 50)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_admin('superadmin') then raise exception 'FORBIDDEN'; end if;
  return public.collection_process_outbox(p_limit, 'admin-retry');
end;
$$;

-- User-facing drain: process only evaluate jobs for self (so rewards arrive without Admin UI)
create or replace function public.collection_drain_my_achievement_jobs(p_limit integer default 20)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  s public.collection_settings%rowtype;
  job public.collection_job_outbox%rowtype;
  n int := 0;
  gres jsonb;
begin
  if uid is null then raise exception 'UNAUTHORIZED'; end if;
  select * into s from public.collection_settings where singleton = true;
  if not found or not coalesce(s.achievements_enabled, true) then
    return jsonb_build_object('ok', false, 'reason', 'DISABLED');
  end if;

  -- Always refresh progress; grant only if auto_grant enabled
  gres := public.collection_evaluate_user_achievements(uid, 'drain', false);
  n := 1;

  for job in
    select * from public.collection_job_outbox
    where status in ('pending', 'failed')
      and kind = 'evaluate_achievements'
      and (payload->>'user_id') = uid::text
      and next_run_at <= now()
    order by created_at
    limit greatest(1, least(coalesce(p_limit, 20), 50))
    for update skip locked
  loop
    update public.collection_job_outbox
    set status = 'running', attempts = attempts + 1, claimed_by = 'user-drain', claimed_at = now(), updated_at = now()
    where id = job.id;
    begin
      perform public.collection_evaluate_user_achievements(uid, coalesce(job.payload->>'trigger', 'drain'), false);
      update public.collection_job_outbox
      set status = 'done', last_error = null, finished_at = now(), updated_at = now()
      where id = job.id;
      n := n + 1;
    exception when others then
      update public.collection_job_outbox
      set status = case when attempts >= 8 then 'dead' else 'failed' end,
          last_error = sqlerrm,
          next_run_at = now() + make_interval(secs => least(3600, (2 ^ least(attempts, 10)) * 15)),
          updated_at = now()
      where id = job.id;
    end;
  end loop;

  return jsonb_build_object('ok', true, 'handled', n, 'evaluate', gres);
end;
$$;

revoke all on function public.collection_drain_my_achievement_jobs(integer) from public, anon, authenticated, service_role;
grant execute on function public.collection_drain_my_achievement_jobs(integer) to authenticated;

-- ── Non-read activity hooks → enqueue evaluate (never fail primary write) ───
create or replace function public.collection_enqueue_user_evaluate(
  p_user uuid,
  p_trigger text,
  p_force boolean default false
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.collection_settings%rowtype;
begin
  if p_user is null then return; end if;
  select * into s from public.collection_settings where singleton = true;
  if not found or not coalesce(s.achievements_enabled, true) then return; end if;

  if coalesce(s.achievements_auto_grant, false) then
    begin
      perform public.collection_evaluate_user_achievements(p_user, p_trigger, false);
    exception when others then
      perform public.collection_enqueue_job(
        'evaluate_achievements',
        jsonb_build_object('user_id', p_user, 'trigger', p_trigger, 'force', p_force),
        'eval:' || p_user::text || ':' || p_trigger,
        0
      );
    end;
  else
    perform public.collection_enqueue_job(
      'evaluate_achievements',
      jsonb_build_object('user_id', p_user, 'trigger', p_trigger, 'force', p_force, 'deferred', true),
      'eval:' || p_user::text || ':' || p_trigger,
      0
    );
  end if;
end;
$$;

create or replace function public.trg_collection_on_author_follow()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  author_user uuid;
begin
  select user_id into author_user from public.authors where id = new.author_id;
  perform public.collection_enqueue_user_evaluate(new.user_id, 'reader_follow');
  if author_user is not null then
    perform public.collection_enqueue_user_evaluate(author_user, 'creator_followers');
  end if;
  return new;
exception when others then
  return new;
end;
$$;

drop trigger if exists trg_collection_on_author_follow on public.author_follows;
create trigger trg_collection_on_author_follow
after insert on public.author_follows
for each row execute function public.trg_collection_on_author_follow();

create or replace function public.trg_collection_on_bookshelf()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.collection_enqueue_user_evaluate(new.user_id, 'reader_bookshelf');
  return new;
exception when others then
  return new;
end;
$$;

drop trigger if exists trg_collection_on_bookshelf on public.bookshelf;
create trigger trg_collection_on_bookshelf
after insert on public.bookshelf
for each row execute function public.trg_collection_on_bookshelf();

create or replace function public.trg_collection_on_chapter_publish()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  author_user uuid;
begin
  if tg_op = 'UPDATE'
     and new.status = 'published'
     and (old.status is distinct from 'published') then
    select a.user_id into author_user
    from public.works w
    join public.authors a on a.id = w.author_id
    where w.id = new.work_id;
    if author_user is not null then
      perform public.collection_enqueue_user_evaluate(author_user, 'creator_publish_chapter');
    end if;
  end if;
  return new;
exception when others then
  return new;
end;
$$;

drop trigger if exists trg_collection_on_chapter_publish on public.chapters;
create trigger trg_collection_on_chapter_publish
after update of status on public.chapters
for each row execute function public.trg_collection_on_chapter_publish();

create or replace function public.trg_collection_on_work_publish()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  author_user uuid;
begin
  if tg_op = 'UPDATE'
     and new.status = 'published'
     and (old.status is distinct from 'published') then
    select user_id into author_user from public.authors where id = new.author_id;
    if author_user is not null then
      perform public.collection_enqueue_user_evaluate(author_user, 'creator_publish_work');
    end if;
  end if;
  return new;
exception when others then
  return new;
end;
$$;

drop trigger if exists trg_collection_on_work_publish on public.works;
create trigger trg_collection_on_work_publish
after update of status on public.works
for each row execute function public.trg_collection_on_work_publish();

-- ── Asset validation registry (server gate before publish) ──────────────────
create table if not exists public.collection_asset_validations (
  id uuid primary key default gen_random_uuid(),
  object_path text not null unique,
  bucket_id text not null default 'collection-assets',
  owner_user_id uuid references public.profiles(id),
  purpose text not null default 'collection_item' check (purpose in (
    'collection_item', 'achievement_icon', 'creator_reward', 'thumbnail', 'preview'
  )),
  mime_declared text,
  mime_detected text,
  byte_size integer check (byte_size is null or byte_size > 0),
  width integer,
  height integer,
  has_alpha boolean,
  sha256 text,
  magic_ok boolean not null default false,
  decode_ok boolean not null default false,
  svg_rejected boolean not null default false,
  path_ok boolean not null default false,
  status text not null default 'pending' check (status in ('pending', 'accepted', 'rejected')),
  reject_reason text,
  validated_by uuid references public.profiles(id),
  validated_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists collection_asset_validations_owner_idx
  on public.collection_asset_validations (owner_user_id, created_at desc);

alter table public.collection_asset_validations enable row level security;
drop policy if exists collection_asset_validations_self on public.collection_asset_validations;
create policy collection_asset_validations_self on public.collection_asset_validations
  for select to authenticated
  using (owner_user_id = auth.uid() or public.is_admin());
grant select on public.collection_asset_validations to authenticated;

create or replace function public.collection_register_asset_validation(p_patch jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  path text := nullif(trim(coalesce(p_patch->>'object_path', '')), '');
  row public.collection_asset_validations%rowtype;
  path_ok boolean := false;
  magic_ok boolean := false;
  svg_rejected boolean := false;
  mime_det text := lower(trim(coalesce(p_patch->>'mime_detected', '')));
  status text := 'pending';
  reason text := null;
begin
  if uid is null then raise exception 'UNAUTHORIZED'; end if;
  if path is null then raise exception 'PATH_REQUIRED'; end if;
  if path ~ '(^/|\.\.|\\|//)' then
    raise exception 'PATH_TRAVERSAL';
  end if;

  path_ok := path !~ '(^/|\.\.)'
    and (storage.foldername(path))[1] in ('draft', 'published', 'thumbs', 'previews', 'legacy', 'achievements', 'creator');

  svg_rejected := mime_det in ('image/svg+xml', 'text/html', 'application/xhtml+xml')
    or path ~* '\.svg$';
  magic_ok := mime_det in ('image/png', 'image/jpeg', 'image/webp') and not svg_rejected;

  if not path_ok then
    status := 'rejected'; reason := 'INVALID_PATH';
  elsif svg_rejected then
    status := 'rejected'; reason := 'SVG_OR_SCRIPTABLE_REJECTED';
  elsif not magic_ok then
    status := 'rejected'; reason := 'MIME_NOT_ALLOWED';
  elsif coalesce((p_patch->>'decode_ok')::boolean, false) is not true then
    status := 'rejected'; reason := 'DECODE_FAILED';
  elsif coalesce((p_patch->>'byte_size')::int, 0) <= 0
     or coalesce((p_patch->>'byte_size')::int, 0) > coalesce((select max_asset_bytes from public.collection_settings where singleton), 5242880) then
    status := 'rejected'; reason := 'SIZE_INVALID';
  elsif coalesce((p_patch->>'width')::int, 0) < 16 or coalesce((p_patch->>'height')::int, 0) < 16 then
    status := 'rejected'; reason := 'DIMENSIONS_TOO_SMALL';
  else
    status := 'accepted';
  end if;

  insert into public.collection_asset_validations as v (
    object_path, owner_user_id, purpose, mime_declared, mime_detected, byte_size,
    width, height, has_alpha, sha256, magic_ok, decode_ok, svg_rejected, path_ok,
    status, reject_reason, validated_by, validated_at
  ) values (
    path, uid,
    coalesce(nullif(p_patch->>'purpose', ''), 'collection_item'),
    nullif(p_patch->>'mime_declared', ''),
    nullif(mime_det, ''),
    nullif(p_patch->>'byte_size', '')::int,
    nullif(p_patch->>'width', '')::int,
    nullif(p_patch->>'height', '')::int,
    (p_patch->>'has_alpha')::boolean,
    nullif(p_patch->>'sha256', ''),
    magic_ok,
    coalesce((p_patch->>'decode_ok')::boolean, false),
    svg_rejected,
    path_ok,
    status,
    reason,
    uid,
    now()
  )
  on conflict (object_path) do update
  set mime_declared = excluded.mime_declared,
      mime_detected = excluded.mime_detected,
      byte_size = excluded.byte_size,
      width = excluded.width,
      height = excluded.height,
      has_alpha = excluded.has_alpha,
      sha256 = excluded.sha256,
      magic_ok = excluded.magic_ok,
      decode_ok = excluded.decode_ok,
      svg_rejected = excluded.svg_rejected,
      path_ok = excluded.path_ok,
      status = excluded.status,
      reject_reason = excluded.reject_reason,
      validated_by = excluded.validated_by,
      validated_at = now()
  returning * into row;

  if row.status <> 'accepted' then
    raise exception '%', coalesce(row.reject_reason, 'ASSET_REJECTED');
  end if;
  return to_jsonb(row);
end;
$$;

revoke all on function public.collection_register_asset_validation(jsonb) from public, anon, authenticated, service_role;
grant execute on function public.collection_register_asset_validation(jsonb) to authenticated;

create or replace function public.collection_require_validated_asset(p_path text)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_path is null or trim(p_path) = '' then
    return true; -- optional path
  end if;
  return exists (
    select 1 from public.collection_asset_validations v
    where v.object_path = p_path and v.status = 'accepted'
  );
end;
$$;

-- ── Stats accuracy upgrades ─────────────────────────────────────────────────
drop function if exists public.collection_reader_stats(uuid, text);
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
  period_unique int;
  period_events int;
  year_unique int;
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
    period_unique := life_chapters;
    select coalesce(sum(p.read_count), 0)::int into period_events
    from public.reader_qualified_read_periods p where p.user_id = uid;
    year_unique := life_chapters;
  else
    select count(distinct p.chapter_id)::int,
           coalesce(sum(p.read_count), 0)::int
      into period_unique, period_events
    from public.reader_qualified_read_periods p
    where p.user_id = uid
      and (p.year > win.start_year or (p.year = win.start_year and p.month >= win.start_month))
      and (p.year < win.end_year or (p.year = win.end_year and p.month <= win.end_month));

    -- Yearly unique must NOT double-count the same chapter across months
    select count(distinct p.chapter_id)::int into year_unique
    from public.reader_qualified_read_periods p
    where p.user_id = uid
      and p.year = coalesce(win.end_year, (select y from public.collection_bangkok_parts(now())));
  end if;

  select jsonb_build_object(
    'user_id', uid,
    'timezone', 'Asia/Bangkok',
    'period', win.period,
    'source', 'reader_qualified_reads',
    'verified', true,
    'lifetime_unique_chapters', life_chapters,
    'period_unique_chapters', period_unique,
    'period_read_events', period_events,
    'period_reread_events', greatest(period_events - period_unique, 0),
    'year_unique_chapters', year_unique,
    'unique_chapters', case when win.period = 'all' then life_chapters else period_unique end,
    'unique_works', (
      select count(distinct work_id)::int from (
        select r.work_id from public.reader_qualified_reads r
        where r.user_id = uid and r.qualification_status = 'qualified'
          and (win.period = 'all' or (r.qualified_at >= win.start_ts and r.qualified_at < win.end_ts))
        union
        select p.work_id from public.reader_qualified_read_periods p
        where p.user_id = uid and win.period <> 'all'
          and (p.year > win.start_year or (p.year = win.start_year and p.month >= win.start_month))
          and (p.year < win.end_year or (p.year = win.end_year and p.month <= win.end_month))
      ) x
    ),
    'completed_works', public.collection_reader_completed_work_count(uid),
    'manga_chapters', (
      select count(*)::int from public.reader_qualified_reads r
      where r.user_id = uid and r.qualification_status = 'qualified' and r.content_type = 'manga'
    ),
    'novel_chapters', (
      select count(*)::int from public.reader_qualified_reads r
      where r.user_id = uid and r.qualification_status = 'qualified' and r.content_type = 'novel'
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
    'uncategorized_weight', coalesce((
      select a.weight_sum from public.reader_category_affinity_monthly a
      where a.user_id = uid
        and a.year = coalesce(win.end_year, (select y from public.collection_bangkok_parts(now())))
        and a.month = coalesce(win.end_month, (select m from public.collection_bangkok_parts(now())))
        and a.category_slug = '__unresolved__'
      limit 1
    ), 0),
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
        group by tag order by c desc limit 10
      ) t
    ), '[]'::jsonb),
    'top_authors', coalesce((
      select jsonb_agg(jsonb_build_object('author_id', author_id, 'chapters', c) order by c desc)
      from (
        select author_id, count(*)::int c
        from public.reader_qualified_reads r
        where r.user_id = uid and r.qualification_status = 'qualified' and r.author_id is not null
        group by author_id order by c desc limit 10
      ) t
    ), '[]'::jsonb)
  ) into out;
  return out;
end;
$$;

revoke all on function public.collection_reader_stats(uuid, text) from public, anon, authenticated, service_role;
grant execute on function public.collection_reader_stats(uuid, text) to authenticated;

-- Paid supporters only: unlocks/work_purchases with successful ledger (transaction_id present)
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
      select count(*) from public.chapters c join public.works w on w.id = c.work_id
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
      join public.works w on w.id = b.work_id where w.author_id = aid
    ),
    'supporters', (
      select count(distinct x.user_id)::int from (
        select u.user_id from public.unlocks u
        join public.chapters c on c.id = u.chapter_id
        join public.works w on w.id = c.work_id
        where w.author_id = aid
          and u.transaction_id is not null
          and exists (
            select 1 from public.coin_ledger cl
            where cl.transaction_id = u.transaction_id and cl.amount < 0
          )
        union
        select wp.user_id from public.work_purchases wp
        join public.works w on w.id = wp.work_id
        where w.author_id = aid
          and wp.transaction_id is not null
          and wp.coins > 0
          and exists (
            select 1 from public.coin_ledger cl
            where cl.transaction_id = wp.transaction_id and cl.amount < 0
          )
      ) x
    ),
    'repeat_supporters', (
      select count(*)::int from (
        select x.user_id from (
          select u.user_id from public.unlocks u
          join public.chapters c on c.id = u.chapter_id
          join public.works w on w.id = c.work_id
          where w.author_id = aid and u.transaction_id is not null
          union all
          select wp.user_id from public.work_purchases wp
          join public.works w on w.id = wp.work_id
          where w.author_id = aid and wp.transaction_id is not null and wp.coins > 0
        ) x
        group by x.user_id having count(*) > 1
      ) r
    ),
    'supporters_source', 'paid_unlocks_and_work_purchases_with_ledger',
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
        select coalesce(nullif(w.category, ''), 'uncategorized') as category,
               count(*)::int c,
               round(100.0 * count(*) / nullif(sum(count(*)) over (), 0), 2) as pct
        from public.works w where w.author_id = aid
        group by 1 order by c desc limit 10
      ) t
    ), '[]'::jsonb),
    'fan_favorite_categories', coalesce((
      select jsonb_agg(jsonb_build_object('slug', slug, 'unique_chapters', c, 'percent', pct) order by c desc)
      from (
        select slug, count(distinct r.chapter_id)::int c,
               round(100.0 * count(distinct r.chapter_id) / nullif(sum(count(distinct r.chapter_id)) over (), 0), 2) as pct
        from public.reader_qualified_reads r
        cross join lateral unnest(r.category_slugs) as slug
        where r.author_id = aid and r.qualification_status = 'qualified'
          and nullif(trim(slug), '') is not null
        group by slug order by c desc limit 10
      ) t
    ), '[]'::jsonb),
    'primary_categories', coalesce((
      select jsonb_agg(jsonb_build_object('category', category, 'works', c) order by c desc)
      from (
        select coalesce(nullif(w.category, ''), 'unknown') as category, count(*)::int c
        from public.works w where w.author_id = aid
        group by 1 order by c desc limit 8
      ) t
    ), '[]'::jsonb),
    'achievements_unlocked', (
      select count(*)::int from public.achievement_grants g where g.user_id = a.user_id
    ),
    'translation_share', (
      select case when count(*) = 0 then 0
        else round(100.0 * count(*) filter (where coalesce(w.origin, 'original') = 'translation') / count(*), 2) end
      from public.works w where w.author_id = aid
    ),
    'canvas_share', (
      select case when count(*) = 0 then 0
        else round(100.0 * count(*) filter (where coalesce(w.origin, 'original') = 'original') / count(*), 2) end
      from public.works w where w.author_id = aid
    ),
    'privacy', 'no_individual_reader_histories'
  );
end;
$$;

revoke all on function public.collection_creator_stats(uuid) from public, anon, authenticated, service_role;
grant execute on function public.collection_creator_stats(uuid) to authenticated;

-- Patch report_qualified_read to use enqueue helper with dedupe when auto_grant off
-- (keep Bangkok periods from 0089; only replace post-qualify job enqueue section via full replace is heavy —
--  instead wrap via updating the enqueue calls by recreating function from 0089 pattern is already present.
--  Soft patch: when auto_grant on, evaluate remains inline in 0089 body.)

-- Storage policies for creator drafts (Phase 3 prep) — path: creator/{user_id}/...
drop policy if exists collection_assets_creator_draft_insert on storage.objects;
create policy collection_assets_creator_draft_insert on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'collection-assets'
    and name !~ '\\.\\.'
    and (storage.foldername(name))[1] = 'creator'
    and (storage.foldername(name))[2] = auth.uid()::text
  );

drop policy if exists collection_assets_creator_draft_select on storage.objects;
create policy collection_assets_creator_draft_select on storage.objects
  for select to authenticated
  using (
    bucket_id = 'collection-assets'
    and name !~ '\\.\\.'
    and (
      ((storage.foldername(name))[1] = 'creator' and (storage.foldername(name))[2] = auth.uid()::text)
      or ((storage.foldername(name))[1] in ('published', 'thumbs', 'previews'))
      or public.is_admin()
    )
  );

drop policy if exists collection_assets_creator_draft_update on storage.objects;
create policy collection_assets_creator_draft_update on storage.objects
  for update to authenticated
  using (
    bucket_id = 'collection-assets'
    and name !~ '\\.\\.'
    and (storage.foldername(name))[1] = 'creator'
    and (storage.foldername(name))[2] = auth.uid()::text
  )
  with check (
    bucket_id = 'collection-assets'
    and name !~ '\\.\\.'
    and (storage.foldername(name))[1] = 'creator'
    and (storage.foldername(name))[2] = auth.uid()::text
  );

drop policy if exists collection_assets_achievements_admin_insert on storage.objects;
create policy collection_assets_achievements_admin_insert on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'collection-assets'
    and public.is_admin('superadmin')
    and (storage.foldername(name))[1] = 'achievements'
    and name !~ '\\.\\.'
  );

commit;
