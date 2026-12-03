begin;

-- Twilight Collection Phase 2 foundation:
-- achievements, privacy, reader/creator stats RPCs, category affinity 1/N.
-- Reuses Phase 1 collection_items / grant_events / ownership. No finance changes.

-- ── Privacy (default private) ───────────────────────────────────────────────
create table if not exists public.reader_privacy_settings (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  stats_public boolean not null default false,
  affinity_public boolean not null default false,
  achievements_public boolean not null default false,
  updated_at timestamptz not null default now()
);

alter table public.reader_privacy_settings enable row level security;

drop policy if exists reader_privacy_settings_self on public.reader_privacy_settings;
create policy reader_privacy_settings_self on public.reader_privacy_settings
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

grant select, insert, update on public.reader_privacy_settings to authenticated;

-- ── Genre achievement counters (NOT affinity) ───────────────────────────────
create table if not exists public.reader_genre_achievement_counts (
  user_id uuid not null references public.profiles(id) on delete cascade,
  category_slug text not null,
  unique_chapter_count integer not null default 0 check (unique_chapter_count >= 0),
  unique_work_count integer not null default 0 check (unique_work_count >= 0),
  updated_at timestamptz not null default now(),
  primary key (user_id, category_slug)
);

alter table public.reader_genre_achievement_counts enable row level security;

drop policy if exists reader_genre_achievement_counts_self on public.reader_genre_achievement_counts;
create policy reader_genre_achievement_counts_self on public.reader_genre_achievement_counts
  for select to authenticated
  using (user_id = auth.uid());

grant select on public.reader_genre_achievement_counts to authenticated;

-- ── Category affinity monthly (weighted 1/N) ────────────────────────────────
create table if not exists public.reader_category_affinity_monthly (
  user_id uuid not null references public.profiles(id) on delete cascade,
  year integer not null check (year between 2000 and 9999),
  month integer not null check (month between 1 and 12),
  category_slug text not null,
  weight_sum numeric(18,8) not null default 0 check (weight_sum >= 0),
  percent numeric(8,4) not null default 0 check (percent >= 0 and percent <= 100),
  unresolved_weight numeric(18,8) not null default 0 check (unresolved_weight >= 0),
  updated_at timestamptz not null default now(),
  primary key (user_id, year, month, category_slug)
);

alter table public.reader_category_affinity_monthly enable row level security;

drop policy if exists reader_category_affinity_monthly_self on public.reader_category_affinity_monthly;
create policy reader_category_affinity_monthly_self on public.reader_category_affinity_monthly
  for select to authenticated
  using (
    user_id = auth.uid()
    or exists (
      select 1 from public.reader_privacy_settings p
      where p.user_id = reader_category_affinity_monthly.user_id
        and p.affinity_public = true
    )
  );

grant select on public.reader_category_affinity_monthly to authenticated;

-- ── Achievement definitions ─────────────────────────────────────────────────
create table if not exists public.achievement_defs (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  title text not null,
  description text not null default '',
  icon_object_path text,
  audience text not null default 'reader' check (audience in ('reader', 'creator', 'both')),
  rule_kind text not null check (rule_kind in (
    'first_qualified_read',
    'qualified_chapters_count',
    'qualified_works_count',
    'qualified_category_chapters',
    'qualified_canvas_works',
    'qualified_translation_works',
    'membership_days',
    'creator_first_published_work',
    'creator_published_chapters',
    'creator_published_category_works',
    'creator_followers_count'
  )),
  rule_params jsonb not null default '{}'::jsonb,
  rule_version integer not null default 1 check (rule_version between 1 and 9999),
  target_category_slug text,
  target_count integer check (target_count is null or target_count > 0),
  is_hidden boolean not null default false,
  is_active boolean not null default true,
  accept_new_grants boolean not null default true,
  published_rule_frozen boolean not null default false,
  created_by uuid references public.profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists achievement_defs_active_idx
  on public.achievement_defs (is_active, audience, rule_kind);

alter table public.achievement_defs enable row level security;

drop policy if exists achievement_defs_public_read on public.achievement_defs;
create policy achievement_defs_public_read on public.achievement_defs
  for select to anon, authenticated
  using (
    is_active = true
    and is_hidden = false
  );

drop policy if exists achievement_defs_admin_all on public.achievement_defs;
create policy achievement_defs_admin_all on public.achievement_defs
  for all to authenticated
  using (public.is_admin('superadmin'))
  with check (public.is_admin('superadmin'));

grant select on public.achievement_defs to anon, authenticated;

-- Multi-reward junction (0..N collection items)
create table if not exists public.achievement_reward_items (
  achievement_id uuid not null references public.achievement_defs(id) on delete cascade,
  item_id uuid not null references public.collection_items(id),
  sort_order integer not null default 0,
  primary key (achievement_id, item_id)
);

alter table public.achievement_reward_items enable row level security;

drop policy if exists achievement_reward_items_read on public.achievement_reward_items;
create policy achievement_reward_items_read on public.achievement_reward_items
  for select to anon, authenticated
  using (
    exists (
      select 1 from public.achievement_defs d
      where d.id = achievement_id
        and d.is_active = true
        and (d.is_hidden = false or public.is_admin('superadmin'))
    )
  );

drop policy if exists achievement_reward_items_admin on public.achievement_reward_items;
create policy achievement_reward_items_admin on public.achievement_reward_items
  for all to authenticated
  using (public.is_admin('superadmin'))
  with check (public.is_admin('superadmin'));

grant select on public.achievement_reward_items to anon, authenticated;

create table if not exists public.achievement_grants (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  achievement_id uuid not null references public.achievement_defs(id),
  rule_version integer not null,
  granted_at timestamptz not null default now(),
  source_ref text,
  payload jsonb not null default '{}'::jsonb,
  unique (user_id, achievement_id)
);

create index if not exists achievement_grants_user_idx
  on public.achievement_grants (user_id, granted_at desc);

alter table public.achievement_grants enable row level security;

drop policy if exists achievement_grants_self_read on public.achievement_grants;
create policy achievement_grants_self_read on public.achievement_grants
  for select to authenticated
  using (
    user_id = auth.uid()
    or public.is_admin()
    or exists (
      select 1 from public.reader_privacy_settings p
      where p.user_id = achievement_grants.user_id
        and p.achievements_public = true
    )
  );

grant select on public.achievement_grants to authenticated;

create table if not exists public.achievement_progress (
  user_id uuid not null references public.profiles(id) on delete cascade,
  achievement_id uuid not null references public.achievement_defs(id) on delete cascade,
  current_count numeric(18,4) not null default 0,
  target_count numeric(18,4),
  updated_at timestamptz not null default now(),
  primary key (user_id, achievement_id)
);

alter table public.achievement_progress enable row level security;

drop policy if exists achievement_progress_self on public.achievement_progress;
create policy achievement_progress_self on public.achievement_progress
  for select to authenticated
  using (user_id = auth.uid() or public.is_admin());

grant select on public.achievement_progress to authenticated;

-- Outbox for retry / reconciliation (achievement failures must not break reading)
create table if not exists public.collection_job_outbox (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in (
    'evaluate_achievements',
    'grant_achievement_rewards',
    'recompute_affinity',
    'recompute_genre_counts',
    'notify_achievement'
  )),
  payload jsonb not null default '{}'::jsonb,
  status text not null default 'pending' check (status in ('pending', 'running', 'done', 'failed', 'dead')),
  attempts integer not null default 0 check (attempts >= 0),
  next_run_at timestamptz not null default now(),
  last_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists collection_job_outbox_poll_idx
  on public.collection_job_outbox (status, next_run_at);

alter table public.collection_job_outbox enable row level security;

drop policy if exists collection_job_outbox_admin on public.collection_job_outbox;
create policy collection_job_outbox_admin on public.collection_job_outbox
  for all to authenticated
  using (public.is_admin('superadmin'))
  with check (public.is_admin('superadmin'));

-- ── Settings flags for Phase 2 ──────────────────────────────────────────────
alter table public.collection_settings
  add column if not exists achievements_enabled boolean not null default true;
alter table public.collection_settings
  add column if not exists reader_stats_enabled boolean not null default true;
alter table public.collection_settings
  add column if not exists creator_stats_enabled boolean not null default true;

-- ── Affinity recompute: weighted 1/N per qualified chapter in period ────────
create or replace function public.collection_recompute_category_affinity(
  p_user uuid,
  p_year integer,
  p_month integer
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  total_w numeric(18,8) := 0;
  unresolved numeric(18,8) := 0;
begin
  if p_user is null then
    raise exception 'UNAUTHORIZED';
  end if;
  if auth.uid() is distinct from p_user and not public.is_admin() then
    raise exception 'FORBIDDEN';
  end if;

  delete from public.reader_category_affinity_monthly
  where user_id = p_user and year = p_year and month = p_month;

  with weights as (
    select
      coalesce(nullif(trim(slug), ''), '__unresolved__') as category_slug,
      sum(1.0 / greatest(cardinality(p.category_slugs), 1))::numeric(18,8) as w
    from public.reader_qualified_read_periods p
    left join lateral unnest(
      case when cardinality(p.category_slugs) = 0 then array[null::text] else p.category_slugs end
    ) as slug on true
    where p.user_id = p_user
      and p.year = p_year
      and p.month = p_month
    group by 1
  ),
  totals as (
    select
      coalesce(sum(w) filter (where category_slug <> '__unresolved__'), 0) as total_w,
      coalesce(sum(w) filter (where category_slug = '__unresolved__'), 0) as unresolved_w
    from weights
  )
  insert into public.reader_category_affinity_monthly (
    user_id, year, month, category_slug, weight_sum, percent, unresolved_weight, updated_at
  )
  select
    p_user,
    p_year,
    p_month,
    w.category_slug,
    w.w,
    case when t.total_w > 0 and w.category_slug <> '__unresolved__'
      then round((w.w / t.total_w) * 100.0, 4)
      else 0
    end,
    t.unresolved_w,
    now()
  from weights w
  cross join totals t;

  select
    coalesce(sum(weight_sum) filter (where category_slug <> '__unresolved__'), 0),
    coalesce(max(unresolved_weight), 0)
  into total_w, unresolved
  from public.reader_category_affinity_monthly
  where user_id = p_user and year = p_year and month = p_month;

  return jsonb_build_object(
    'user_id', p_user,
    'year', p_year,
    'month', p_month,
    'total_weight', total_w,
    'unresolved_weight', unresolved
  );
end;
$$;

revoke all on function public.collection_recompute_category_affinity(uuid, integer, integer) from public, anon, authenticated, service_role;
grant execute on function public.collection_recompute_category_affinity(uuid, integer, integer) to authenticated;

-- Genre achievement counts from unique qualified chapters (not affinity %)
create or replace function public.collection_recompute_genre_achievement_counts(p_user uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_user is null then raise exception 'UNAUTHORIZED'; end if;
  if auth.uid() is distinct from p_user and not public.is_admin() then
    raise exception 'FORBIDDEN';
  end if;

  delete from public.reader_genre_achievement_counts where user_id = p_user;

  insert into public.reader_genre_achievement_counts (
    user_id, category_slug, unique_chapter_count, unique_work_count, updated_at
  )
  select
    p_user,
    slug,
    count(distinct q.chapter_id)::int,
    count(distinct q.work_id)::int,
    now()
  from public.reader_qualified_reads q
  cross join lateral unnest(q.category_slugs) as slug
  where q.user_id = p_user
    and q.qualification_status = 'qualified'
    and nullif(trim(slug), '') is not null
  group by slug;

  return jsonb_build_object('user_id', p_user, 'categories', (
    select count(*) from public.reader_genre_achievement_counts where user_id = p_user
  ));
end;
$$;

revoke all on function public.collection_recompute_genre_achievement_counts(uuid) from public, anon, authenticated, service_role;
grant execute on function public.collection_recompute_genre_achievement_counts(uuid) to authenticated;

-- Reader statistics (verified from qualified reads; never use views)
create or replace function public.collection_reader_stats(p_user uuid default auth.uid())
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := coalesce(p_user, auth.uid());
  privacy public.reader_privacy_settings%rowtype;
  out jsonb;
begin
  if uid is null then raise exception 'UNAUTHORIZED'; end if;
  if auth.uid() is distinct from uid and not public.is_admin() then
    select * into privacy from public.reader_privacy_settings where user_id = uid;
    if not found or privacy.stats_public is not true then
      raise exception 'FORBIDDEN';
    end if;
  end if;

  select jsonb_build_object(
    'user_id', uid,
    'source', 'reader_qualified_reads',
    'verified', true,
    'unique_chapters', (select count(*) from public.reader_qualified_reads r where r.user_id = uid and r.qualification_status = 'qualified'),
    'unique_works', (select count(distinct work_id) from public.reader_qualified_reads r where r.user_id = uid and r.qualification_status = 'qualified'),
    'manga_chapters', (select count(*) from public.reader_qualified_reads r where r.user_id = uid and r.qualification_status = 'qualified' and r.content_type = 'manga'),
    'novel_chapters', (select count(*) from public.reader_qualified_reads r where r.user_id = uid and r.qualification_status = 'qualified' and r.content_type = 'novel'),
    'translation_works', (select count(distinct work_id) from public.reader_qualified_reads r where r.user_id = uid and r.qualification_status = 'qualified' and r.work_origin = 'translation'),
    'original_canvas_works', (select count(distinct work_id) from public.reader_qualified_reads r where r.user_id = uid and r.qualification_status = 'qualified' and r.work_origin = 'original'),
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
        where r.user_id = uid and r.qualification_status = 'qualified'
        group by author_id
        order by c desc
        limit 10
      ) t
    ), '[]'::jsonb),
    'note', 'completed_works_estimate_excluded_until finish rules land; historical estimates not mixed into verified totals'
  ) into out;

  return out;
end;
$$;

revoke all on function public.collection_reader_stats(uuid) from public, anon, authenticated, service_role;
grant execute on function public.collection_reader_stats(uuid) to authenticated;

-- Creator statistics (own author only; no per-reader reading history)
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
    'works_count', (select count(*) from public.works w where w.author_id = aid),
    'published_chapters', (select count(*) from public.chapters c join public.works w on w.id = c.work_id where w.author_id = aid and c.status = 'published'),
    'completed_works', (select count(*) from public.works w where w.author_id = aid and w.completed is true),
    'unique_readers', (select count(distinct user_id) from public.reader_qualified_reads r where r.author_id = aid and r.qualification_status = 'qualified'),
    'followers', (
      select count(*) from public.bookshelf b
      join public.works w on w.id = b.work_id
      where w.author_id = aid
    ),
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

-- Admin upsert achievement (declarative params only — no executable SQL from UI)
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
  reward_ids uuid[];
  item uuid;
begin
  if not public.is_admin('superadmin') then
    raise exception 'FORBIDDEN';
  end if;

  insert into public.achievement_defs as d (
    id, code, title, description, icon_object_path, audience, rule_kind, rule_params,
    rule_version, target_category_slug, target_count, is_hidden, is_active, accept_new_grants,
    published_rule_frozen, created_by, updated_at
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
      updated_at = now()
  returning * into row;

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
  values (auth.uid(), 'ADMIN_UPSERT_ACHIEVEMENT', 'achievement_defs', row.id::text, to_jsonb(row));

  return to_jsonb(row);
end;
$$;

revoke all on function public.admin_upsert_achievement(uuid, jsonb) from public, anon, authenticated, service_role;
grant execute on function public.admin_upsert_achievement(uuid, jsonb) to authenticated;

create or replace function public.admin_list_achievements(
  p_query text default null,
  p_limit integer default 200,
  p_offset integer default 0
)
returns setof public.achievement_defs
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then raise exception 'FORBIDDEN'; end if;
  return query
  select d.*
  from public.achievement_defs d
  where p_query is null or d.code ilike '%'||p_query||'%' or d.title ilike '%'||p_query||'%'
  order by d.updated_at desc
  limit greatest(1, least(coalesce(p_limit, 200), 500))
  offset greatest(0, coalesce(p_offset, 0));
end;
$$;

revoke all on function public.admin_list_achievements(text, integer, integer) from public, anon, authenticated, service_role;
grant execute on function public.admin_list_achievements(text, integer, integer) to authenticated;

-- Grant achievement + collection rewards (idempotent; uses Phase 1 grant engine)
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
begin
  if not public.is_admin('superadmin') then
    raise exception 'FORBIDDEN';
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
      insert into public.collection_job_outbox(kind, payload, last_error)
      values (
        'grant_achievement_rewards',
        jsonb_build_object('user_id', p_user, 'achievement_id', p_achievement, 'item_id', reward.item_id),
        sqlerrm
      );
    end;
  end loop;

  begin
    insert into public.user_notifications(user_id, kind, title, body)
    values (
      p_user,
      'achievement',
      'ปลดล็อกความสำเร็จ',
      d.title
    )
    returning id into notify_id;
  exception when others then
    insert into public.collection_job_outbox(kind, payload, last_error)
    values (
      'notify_achievement',
      jsonb_build_object('user_id', p_user, 'achievement_id', p_achievement),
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

revoke all on function public.collection_grant_achievement(uuid, uuid, text) from public, anon, authenticated, service_role;
grant execute on function public.collection_grant_achievement(uuid, uuid, text) to authenticated;

-- Reader-facing: my achievements + progress (hides locked hidden defs)
create or replace function public.collection_list_my_achievements(p_user uuid default auth.uid())
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := coalesce(p_user, auth.uid());
begin
  if uid is null then raise exception 'UNAUTHORIZED'; end if;
  if auth.uid() is distinct from uid and not public.is_admin() then
    raise exception 'FORBIDDEN';
  end if;

  return coalesce((
    select jsonb_agg(row_to_json(t)::jsonb order by t.sort_ts desc)
    from (
      select
        d.id,
        d.code,
        d.title,
        d.description,
        d.icon_object_path,
        d.rule_kind,
        d.target_count,
        d.is_hidden,
        g.granted_at,
        g.rule_version as granted_rule_version,
        coalesce(p.current_count, 0) as current_count,
        coalesce(p.target_count, d.target_count) as progress_target,
        (g.id is not null) as unlocked,
        coalesce(g.granted_at, p.updated_at, d.created_at) as sort_ts
      from public.achievement_defs d
      left join public.achievement_grants g
        on g.achievement_id = d.id and g.user_id = uid
      left join public.achievement_progress p
        on p.achievement_id = d.id and p.user_id = uid
      where d.is_active = true
        and d.audience in ('reader', 'both')
        and (d.is_hidden = false or g.id is not null)
    ) t
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.collection_list_my_achievements(uuid) from public, anon, authenticated, service_role;
grant execute on function public.collection_list_my_achievements(uuid) to authenticated;

-- Discover public collection items (owned list stays ownership-only)
create or replace function public.collection_list_discoverable_v2(
  p_query text default null,
  p_limit integer default 100,
  p_offset integer default 0
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  return coalesce((
    select jsonb_agg(to_jsonb(i) order by i.updated_at desc)
    from (
      select
        id, slug, name, description, item_type, rarity, is_limited,
        visibility, distribution_status, preview_object_path, thumbnail_object_path
      from public.collection_items
      where visibility = 'public'
        and review_status = 'approved'
        and asset_status <> 'revoked_display'
        and (
          p_query is null
          or name ilike '%'||p_query||'%'
          or slug ilike '%'||p_query||'%'
        )
      order by updated_at desc
      limit greatest(1, least(coalesce(p_limit, 100), 300))
      offset greatest(0, coalesce(p_offset, 0))
    ) i
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.collection_list_discoverable_v2(text, integer, integer) from public, anon, authenticated, service_role;
grant execute on function public.collection_list_discoverable_v2(text, integer, integer) to anon, authenticated;

create or replace function public.collection_upsert_privacy_settings(p_patch jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  row public.reader_privacy_settings%rowtype;
begin
  if uid is null then raise exception 'UNAUTHORIZED'; end if;
  insert into public.reader_privacy_settings(user_id, stats_public, affinity_public, achievements_public, updated_at)
  values (
    uid,
    coalesce((p_patch->>'stats_public')::boolean, false),
    coalesce((p_patch->>'affinity_public')::boolean, false),
    coalesce((p_patch->>'achievements_public')::boolean, false),
    now()
  )
  on conflict (user_id) do update
  set stats_public = coalesce((p_patch->>'stats_public')::boolean, public.reader_privacy_settings.stats_public),
      affinity_public = coalesce((p_patch->>'affinity_public')::boolean, public.reader_privacy_settings.affinity_public),
      achievements_public = coalesce((p_patch->>'achievements_public')::boolean, public.reader_privacy_settings.achievements_public),
      updated_at = now()
  returning * into row;
  return to_jsonb(row);
end;
$$;

revoke all on function public.collection_upsert_privacy_settings(jsonb) from public, anon, authenticated, service_role;
grant execute on function public.collection_upsert_privacy_settings(jsonb) to authenticated;

-- Extend client flags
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
      'reader_stats_enabled', false,
      'creator_stats_enabled', false
    );
  end if;
  return jsonb_build_object(
    'collection_enabled', s.collection_enabled,
    'profile_collection_picker_enabled', s.profile_collection_picker_enabled,
    'qualified_reads_enabled', s.qualified_reads_enabled,
    'achievements_enabled', coalesce(s.achievements_enabled, true),
    'reader_stats_enabled', coalesce(s.reader_stats_enabled, true),
    'creator_stats_enabled', coalesce(s.creator_stats_enabled, true)
  );
end;
$$;

revoke all on function public.collection_client_flags() from public, anon, authenticated, service_role;
grant execute on function public.collection_client_flags() to anon, authenticated;

grant select on public.achievement_defs to authenticated;
grant select on public.achievement_reward_items to authenticated;
grant select on public.achievement_grants to authenticated;
grant select on public.achievement_progress to authenticated;
grant select on public.reader_genre_achievement_counts to authenticated;
grant select on public.reader_category_affinity_monthly to authenticated;
grant select on public.reader_privacy_settings to authenticated;

commit;
