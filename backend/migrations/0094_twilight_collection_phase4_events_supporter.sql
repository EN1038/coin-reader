begin;

-- Twilight Collection Phase 4: Events + Supporter cosmetic bridge.
-- ADDITIVE ONLY. Does not modify applied migrations' tables destructively.
--
-- Product guardrails (enforced by design, not by flag):
--   * voluntary events only: NO Battle Pass / XP / Reader Level / Daily-Weekly missions /
--     competitive leaderboards / new paid entry.
--   * Display timezone Asia/Bangkok; ALL windows are evaluated with server time (now()).
--   * Event progress is ALWAYS bounded by [window_start, window_end]. Lifetime counters
--     are never used. Financial signals come only from ledger kinds
--     chapter_unlock / work_unlock / tip with a real wallet debit.
--   * Supporter bridge is READ-ONLY against financial data (reader_topup_cycle,
--     reader_rank_defs, reader_cosmetic_rank, profiles.comment_frame/profile_frame).
--     It never writes gold / bonus_percent / ledger / writer tier / diamond / payout,
--     and apply_reader_topup_cycle is untouched (collection failure cannot break top-up).

-- ── Feature flags ───────────────────────────────────────────────────────────
alter table public.collection_settings
  add column if not exists events_enabled boolean not null default false,
  add column if not exists supporter_cosmetics_bridge_enabled boolean not null default false;

-- ── Tables ──────────────────────────────────────────────────────────────────
create table if not exists public.collection_events (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9][a-z0-9-]{1,159}$'),
  name text not null check (length(trim(name)) between 1 and 160),
  description text not null default '' check (length(description) <= 4000),
  banner_object_path text,
  thumbnail_object_path text,
  event_type text not null check (event_type in (
    'website_launch', 'anniversary', 'seasonal', 'genre_reading',
    'canvas_celebration', 'creator_collaboration', 'community_celebration', 'special_collection'
  )),
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  claim_ends_at timestamptz,
  target_audience text not null default 'all' check (target_audience in ('all', 'reader', 'creator', 'supporter')),
  participation_mode text not null default 'auto_tracking' check (participation_mode in ('auto_tracking', 'opt_in')),
  visibility text not null default 'public' check (visibility in ('public', 'unlisted', 'hidden')),
  status text not null default 'draft' check (status in ('draft', 'scheduled', 'active', 'ended', 'cancelled', 'archived')),
  status_reason text,
  related_category_slug text references public.categories(slug) on update cascade on delete set null,
  related_author_id uuid references public.authors(id) on delete set null,
  related_work_id uuid references public.works(id) on delete set null,
  metadata jsonb not null default '{}'::jsonb,
  created_by uuid references public.profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ends_at > starts_at),
  check (claim_ends_at is null or claim_ends_at >= ends_at),
  check (banner_object_path is null or banner_object_path !~ '(^/|\.\.)'),
  check (thumbnail_object_path is null or thumbnail_object_path !~ '(^/|\.\.)')
);

create index if not exists collection_events_listing_idx
  on public.collection_events (status, visibility, starts_at desc);
create index if not exists collection_events_window_idx
  on public.collection_events (starts_at, ends_at);

create table if not exists public.collection_event_rules (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.collection_events(id) on delete cascade,
  rule_type text not null check (rule_type in (
    'qualified_reads',          -- distinct qualified chapters in window (optional category/author/work scope)
    'qualified_distinct_works', -- distinct works with a qualified read in window
    'paid_unlock_count',        -- chapter_unlock/work_unlock spends in window (optional author/work scope)
    'tip_count',                -- tip spends in window (optional author scope)
    'paid_gold_spent',          -- sum of wallet debit for the 3 allowed kinds in window
    'follow_creator',           -- follow of author_id created inside window
    'bookshelf_add',            -- bookshelf adds inside window (optional work scope)
    'opt_in'                    -- participation alone
  )),
  target_value numeric(18,2) not null default 1 check (target_value > 0),
  category_slug text references public.categories(slug) on update cascade,
  author_id uuid references public.authors(id),
  work_id uuid references public.works(id),
  rule_version integer not null default 1 check (rule_version between 1 and 9999),
  sort_order integer not null default 0,
  created_at timestamptz not null default now()
);

create index if not exists collection_event_rules_event_idx
  on public.collection_event_rules (event_id, sort_order);

create table if not exists public.collection_event_rewards (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.collection_events(id) on delete cascade,
  collection_item_id uuid not null references public.collection_items(id),
  sort_order integer not null default 0,
  is_limited boolean not null default false,
  created_at timestamptz not null default now(),
  unique (event_id, collection_item_id)
);

create index if not exists collection_event_rewards_item_idx
  on public.collection_event_rewards (collection_item_id);

create table if not exists public.collection_event_participation (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.collection_events(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  opted_in_at timestamptz not null default now(),
  source text not null default 'user' check (source in ('user', 'admin')),
  unique (event_id, user_id)
);

create index if not exists collection_event_participation_user_idx
  on public.collection_event_participation (user_id, opted_in_at desc);

create table if not exists public.collection_event_grants (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.collection_events(id),
  user_id uuid not null references public.profiles(id),
  collection_item_id uuid not null references public.collection_items(id),
  ownership_id uuid references public.collection_ownership(id),
  grant_event_id uuid not null references public.collection_grant_events(id),
  rule_snapshot jsonb not null default '[]'::jsonb,
  granted_at timestamptz not null default now(),
  unique (event_id, user_id, collection_item_id)
);

create index if not exists collection_event_grants_user_idx
  on public.collection_event_grants (user_id, granted_at desc);

-- ── RLS ─────────────────────────────────────────────────────────────────────
-- Helper (definer) so anon policies need not read collection_settings (admin-only RLS).
create or replace function public.collection_events_enabled()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select s.events_enabled and s.collection_enabled
    from public.collection_settings s
    where s.singleton = true
  ), false);
$$;

revoke all on function public.collection_events_enabled() from public, anon, authenticated, service_role;
grant execute on function public.collection_events_enabled() to anon, authenticated;

alter table public.collection_events enable row level security;
alter table public.collection_event_rules enable row level security;
alter table public.collection_event_rewards enable row level security;
alter table public.collection_event_participation enable row level security;
alter table public.collection_event_grants enable row level security;

drop policy if exists collection_events_read on public.collection_events;
create policy collection_events_read on public.collection_events
  for select
  using (
    public.is_admin()
    or (
      public.collection_events_enabled()
      and visibility in ('public', 'unlisted')
      and status in ('scheduled', 'active', 'ended')
    )
  );

drop policy if exists collection_event_rules_read on public.collection_event_rules;
create policy collection_event_rules_read on public.collection_event_rules
  for select
  using (exists (select 1 from public.collection_events e where e.id = event_id));

drop policy if exists collection_event_rewards_read on public.collection_event_rewards;
create policy collection_event_rewards_read on public.collection_event_rewards
  for select
  using (exists (select 1 from public.collection_events e where e.id = event_id));

drop policy if exists collection_event_participation_self_read on public.collection_event_participation;
create policy collection_event_participation_self_read on public.collection_event_participation
  for select to authenticated
  using (user_id = auth.uid() or public.is_admin());

drop policy if exists collection_event_grants_self_read on public.collection_event_grants;
create policy collection_event_grants_self_read on public.collection_event_grants
  for select to authenticated
  using (user_id = auth.uid() or public.is_admin());

grant select on public.collection_events to anon, authenticated;
grant select on public.collection_event_rules to anon, authenticated;
grant select on public.collection_event_rewards to anon, authenticated;
grant select on public.collection_event_participation to authenticated;
grant select on public.collection_event_grants to authenticated;

-- ── Outbox: new job kind ────────────────────────────────────────────────────
alter table public.collection_job_outbox drop constraint if exists collection_job_outbox_kind_check;
alter table public.collection_job_outbox add constraint collection_job_outbox_kind_check check (kind in (
  'evaluate_achievements',
  'grant_achievement_rewards',
  'recompute_affinity',
  'recompute_genre_counts',
  'notify_achievement',
  'evaluate_creator_rewards',
  'evaluate_events'
));

-- ── Time helpers (server time only) ─────────────────────────────────────────
-- Stored status 'scheduled'/'active' = published intent; the visible phase is derived from now().
create or replace function public.collection_event_effective_status(
  p_status text,
  p_starts timestamptz,
  p_ends timestamptz
)
returns text
language sql
stable
set search_path = ''
as $$
  select case
    when p_status in ('draft', 'cancelled', 'archived', 'ended') then p_status
    when now() < p_starts then 'scheduled'
    when now() < p_ends then 'active'
    else 'ended'
  end;
$$;

-- ── Internal grant (no admin gate): same tables / idempotency contract as collection_grant_item ──
-- collection_grant_item is superadmin-only (auth.uid() based) so it cannot serve automated grants.
create or replace function public.collection_internal_grant_item(
  p_user uuid,
  p_item uuid,
  p_source_kind text,
  p_source_ref text,
  p_reason text,
  p_idempotency_key uuid,
  p_actor uuid default null,
  p_payload jsonb default '{}'::jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_key uuid := coalesce(p_idempotency_key, gen_random_uuid());
  v_grant public.collection_grant_events%rowtype;
  v_own public.collection_ownership%rowtype;
begin
  if p_user is null or p_item is null then
    raise exception 'INVALID_ARGUMENTS';
  end if;

  -- Serialize ownership mutation per (user,item): concurrent grants cannot double-insert/race counters.
  perform pg_advisory_xact_lock(hashtextextended('collection-own:' || p_user::text || ':' || p_item::text, 0));

  perform 1 from public.collection_items where id = p_item;
  if not found then
    raise exception 'ITEM_NOT_FOUND';
  end if;

  insert into public.collection_grant_events (
    user_id, item_id, source_kind, source_ref, idempotency_key, actor_id, reason, payload
  ) values (
    p_user, p_item, p_source_kind, p_source_ref, v_key, p_actor, p_reason, coalesce(p_payload, '{}'::jsonb)
  )
  on conflict (idempotency_key) do nothing
  returning * into v_grant;

  if not found then
    select * into strict v_grant from public.collection_grant_events where idempotency_key = v_key;
    select * into v_own
    from public.collection_ownership
    where user_id = p_user and item_id = p_item and ownership_status = 'active';
    return jsonb_build_object(
      'grant_id', v_grant.id,
      'ownership_id', v_own.id,
      'user_id', p_user,
      'item_id', p_item,
      'replayed', true
    );
  end if;

  update public.collection_ownership
  set active_grant_count = active_grant_count + 1,
      last_granted_at = now()
  where user_id = p_user and item_id = p_item and ownership_status = 'active'
  returning * into v_own;

  if not found then
    insert into public.collection_ownership (
      user_id, item_id, ownership_status, active_grant_count, acquired_at, last_granted_at
    ) values (p_user, p_item, 'active', 1, now(), now())
    returning * into v_own;
  end if;

  return jsonb_build_object(
    'grant_id', v_grant.id,
    'ownership_id', v_own.id,
    'user_id', p_user,
    'item_id', p_item,
    'replayed', false
  );
end;
$$;

revoke all on function public.collection_internal_grant_item(uuid, uuid, text, text, text, uuid, uuid, jsonb)
  from public, anon, authenticated, service_role;

-- ── Financial signals (READ-ONLY, time-bounded, 3 ledger kinds only) ───────
create or replace function public.collection_event_spend_txs(
  p_user uuid,
  p_from timestamptz,
  p_to timestamptz,
  p_kinds text[] default array['chapter_unlock', 'work_unlock', 'tip']
)
returns table (
  tx_id uuid,
  tx_kind text,
  spent_at timestamptz,
  spent_amount numeric,
  spend_work_id uuid,
  spend_author_id uuid
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    s.id,
    s.kind,
    s.created_at,
    s.amount,
    s.wid,
    coalesce(s.writer_author, (select w.author_id from public.works w where w.id = s.wid))
  from (
    select
      lt.id,
      lt.kind::text as kind,
      lt.created_at,
      abs(cl.amount) as amount,
      coalesce(
        (select u.work_id from public.unlocks u where u.transaction_id = lt.id limit 1),
        (select wp.work_id from public.work_purchases wp where wp.transaction_id = lt.id limit 1)
      ) as wid,
      (
        select c2.author_id from public.coin_ledger c2
        where c2.transaction_id = lt.id and c2.account = 'writer_payable'
        limit 1
      ) as writer_author
    from public.ledger_transactions lt
    join public.coin_ledger cl
      on cl.transaction_id = lt.id
     and cl.account = 'wallet'
     and cl.user_id = p_user
     and cl.amount < 0
    where p_user is not null
      and lt.kind::text = any (p_kinds)
      and lt.kind::text in ('chapter_unlock', 'work_unlock', 'tip')
      and lt.created_at >= p_from
      and lt.created_at <= p_to
  ) s;
$$;

revoke all on function public.collection_event_spend_txs(uuid, timestamptz, timestamptz, text[])
  from public, anon, authenticated, service_role;

-- ── Rule metric: ALWAYS windowed ────────────────────────────────────────────
create or replace function public.collection_event_rule_metric(
  p_user uuid,
  p_rule public.collection_event_rules,
  p_from timestamptz,
  p_to timestamptz
)
returns numeric
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v numeric := 0;
begin
  if p_user is null or p_from is null or p_to is null or p_to < p_from then
    return 0;
  end if;

  case p_rule.rule_type
    when 'qualified_reads' then
      select count(distinct r.chapter_id)::numeric into v
      from public.reader_qualified_reads r
      where r.user_id = p_user
        and r.qualification_status = 'qualified'
        and r.qualified_at >= p_from and r.qualified_at <= p_to
        and (p_rule.category_slug is null or p_rule.category_slug = any (r.category_slugs))
        and (p_rule.author_id is null or r.author_id = p_rule.author_id)
        and (p_rule.work_id is null or r.work_id = p_rule.work_id);

    when 'qualified_distinct_works' then
      select count(distinct r.work_id)::numeric into v
      from public.reader_qualified_reads r
      where r.user_id = p_user
        and r.qualification_status = 'qualified'
        and r.qualified_at >= p_from and r.qualified_at <= p_to
        and (p_rule.category_slug is null or p_rule.category_slug = any (r.category_slugs))
        and (p_rule.author_id is null or r.author_id = p_rule.author_id)
        and (p_rule.work_id is null or r.work_id = p_rule.work_id);

    when 'paid_unlock_count' then
      select count(*)::numeric into v
      from public.collection_event_spend_txs(p_user, p_from, p_to, array['chapter_unlock', 'work_unlock']) t
      where (p_rule.author_id is null or t.spend_author_id = p_rule.author_id)
        and (p_rule.work_id is null or t.spend_work_id = p_rule.work_id);

    when 'tip_count' then
      select count(*)::numeric into v
      from public.collection_event_spend_txs(p_user, p_from, p_to, array['tip']) t
      where (p_rule.author_id is null or t.spend_author_id = p_rule.author_id)
        and (p_rule.work_id is null or t.spend_work_id = p_rule.work_id);

    when 'paid_gold_spent' then
      select coalesce(sum(t.spent_amount), 0)::numeric into v
      from public.collection_event_spend_txs(p_user, p_from, p_to) t
      where (p_rule.author_id is null or t.spend_author_id = p_rule.author_id)
        and (p_rule.work_id is null or t.spend_work_id = p_rule.work_id);

    when 'follow_creator' then
      select count(*)::numeric into v
      from public.author_follows af
      where af.user_id = p_user
        and af.author_id = p_rule.author_id
        and af.created_at >= p_from and af.created_at <= p_to;

    when 'bookshelf_add' then
      select count(*)::numeric into v
      from public.bookshelf b
      where b.user_id = p_user
        and b.created_at >= p_from and b.created_at <= p_to
        and (p_rule.work_id is null or b.work_id = p_rule.work_id);

    when 'opt_in' then
      select case when exists (
        select 1 from public.collection_event_participation pt
        where pt.event_id = p_rule.event_id and pt.user_id = p_user and pt.opted_in_at <= p_to
      ) then 1 else 0 end into v;

    else
      v := 0;
  end case;

  return coalesce(v, 0);
end;
$$;

revoke all on function public.collection_event_rule_metric(uuid, public.collection_event_rules, timestamptz, timestamptz)
  from public, anon, authenticated, service_role;

-- ── Per-user progress (internal) ────────────────────────────────────────────
-- Window: auto_tracking => [starts_at, min(now, ends_at)]
--         opt_in        => [max(starts_at, opted_in_at), min(now, ends_at)]  (no retroactive tracking before consent)
create or replace function public.collection_event_progress_internal(p_user uuid, p_event uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  e public.collection_events%rowtype;
  part public.collection_event_participation%rowtype;
  rl public.collection_event_rules%rowtype;
  v_eff text;
  v_from timestamptz;
  v_to timestamptz;
  v_claim_end timestamptz;
  v_rules jsonb := '[]'::jsonb;
  v_cur numeric;
  v_all_done boolean := true;
  v_n integer := 0;
  v_opted boolean := false;
  v_aud boolean := true;
  v_open boolean;
  v_eligible boolean;
  v_reason text;
  v_granted jsonb;
begin
  select * into strict e from public.collection_events where id = p_event;

  select * into part
  from public.collection_event_participation
  where event_id = e.id and user_id = p_user;
  v_opted := found;

  v_eff := public.collection_event_effective_status(e.status, e.starts_at, e.ends_at);
  v_claim_end := coalesce(e.claim_ends_at, e.ends_at);
  v_from := e.starts_at;
  if e.participation_mode = 'opt_in' and v_opted then
    v_from := greatest(e.starts_at, part.opted_in_at);
  end if;
  v_to := least(now(), e.ends_at);

  v_aud := case e.target_audience
    when 'creator' then exists (
      select 1 from public.authors a where a.user_id = p_user and a.status = 'approved'
    )
    when 'supporter' then exists (
      select 1 from public.collection_event_spend_txs(p_user, e.starts_at, v_to)
    )
    else true
  end;

  for rl in
    select * from public.collection_event_rules
    where event_id = e.id
    order by sort_order, created_at, id
  loop
    v_n := v_n + 1;
    v_cur := public.collection_event_rule_metric(p_user, rl, v_from, v_to);
    if v_cur < rl.target_value then
      v_all_done := false;
    end if;
    v_rules := v_rules || jsonb_build_array(jsonb_build_object(
      'rule_id', rl.id,
      'rule_type', rl.rule_type,
      'rule_version', rl.rule_version,
      'category_slug', rl.category_slug,
      'author_id', rl.author_id,
      'work_id', rl.work_id,
      'current', v_cur,
      'target', rl.target_value,
      'done', v_cur >= rl.target_value
    ));
  end loop;

  v_open := e.status in ('scheduled', 'active', 'ended')
    and e.visibility in ('public', 'unlisted')
    and now() >= e.starts_at
    and now() <= v_claim_end;

  v_eligible := v_open
    and v_aud
    and (e.participation_mode = 'auto_tracking' or v_opted)
    and (
      (v_n = 0 and e.participation_mode = 'opt_in')
      or (v_n > 0 and v_all_done)
    );

  v_reason := case
    when e.status not in ('scheduled', 'active', 'ended') then 'NOT_PUBLISHED'
    when e.visibility = 'hidden' then 'NOT_PUBLISHED'
    when now() < e.starts_at then 'NOT_STARTED'
    when now() > v_claim_end then 'CLAIM_CLOSED'
    when not v_aud then 'AUDIENCE_MISMATCH'
    when e.participation_mode = 'opt_in' and not v_opted then 'OPT_IN_REQUIRED'
    when v_n = 0 and e.participation_mode = 'auto_tracking' then 'NO_RULES'
    when v_n > 0 and not v_all_done then 'IN_PROGRESS'
    else 'ELIGIBLE'
  end;

  select coalesce(jsonb_agg(jsonb_build_object(
    'item_id', g.collection_item_id,
    'ownership_id', g.ownership_id,
    'granted_at', g.granted_at
  ) order by g.granted_at), '[]'::jsonb)
  into v_granted
  from public.collection_event_grants g
  where g.event_id = e.id and g.user_id = p_user;

  return jsonb_build_object(
    'event_id', e.id,
    'event_slug', e.slug,
    'status', e.status,
    'effective_status', v_eff,
    'participation_mode', e.participation_mode,
    'opted_in', v_opted,
    'opted_in_at', part.opted_in_at,
    'window_from', v_from,
    'window_to', v_to,
    'claim_ends_at', v_claim_end,
    'claim_open', v_open,
    'audience_ok', v_aud,
    'rules', v_rules,
    'rule_count', v_n,
    'all_rules_done', (v_n > 0 and v_all_done),
    'eligible', v_eligible,
    'reason', v_reason,
    'granted', v_granted,
    'display_timezone', 'Asia/Bangkok',
    'server_now', now()
  );
end;
$$;

revoke all on function public.collection_event_progress_internal(uuid, uuid)
  from public, anon, authenticated, service_role;

-- ── Apply grants: idempotent + concurrency-safe ─────────────────────────────
create or replace function public.collection_event_apply_grants(
  p_user uuid,
  p_event uuid,
  p_progress jsonb default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  e public.collection_events%rowtype;
  rw record;
  v_item public.collection_items%rowtype;
  v_key uuid;
  v_g jsonb;
  v_new integer := 0;
  v_granted jsonb := '[]'::jsonb;
  v_skipped jsonb := '[]'::jsonb;
  v_failed integer := 0;
  v_snapshot jsonb := coalesce(p_progress->'rules', '[]'::jsonb);
begin
  -- One evaluator per (event,user) at a time; second caller waits then sees rows and replays.
  perform pg_advisory_xact_lock(hashtextextended('collection-event:' || p_event::text || ':' || p_user::text, 0));

  select * into strict e from public.collection_events where id = p_event;

  -- Re-check window under lock (never grant after claim deadline / for cancelled events).
  if e.status not in ('scheduled', 'active', 'ended')
     or now() < e.starts_at
     or now() > coalesce(e.claim_ends_at, e.ends_at) then
    return jsonb_build_object('ok', false, 'reason', 'CLAIM_CLOSED');
  end if;

  for rw in
    select r.* from public.collection_event_rewards r
    where r.event_id = e.id
    order by r.sort_order, r.created_at, r.id
  loop
    if exists (
      select 1 from public.collection_event_grants g
      where g.event_id = e.id and g.user_id = p_user and g.collection_item_id = rw.collection_item_id
    ) then
      continue;
    end if;

    begin
      select * into v_item from public.collection_items where id = rw.collection_item_id;
      if not found or v_item.review_status <> 'approved' or v_item.asset_status = 'revoked_display' then
        v_skipped := v_skipped || jsonb_build_array(jsonb_build_object('item_id', rw.collection_item_id, 'reason', 'ITEM_NOT_GRANTABLE'));
        continue;
      end if;

      v_key := public.collection_stable_uuid(
        'event-grant:' || e.id::text || ':' || p_user::text || ':' || rw.collection_item_id::text
      );

      v_g := public.collection_internal_grant_item(
        p_user, rw.collection_item_id, 'event', 'event:' || e.id::text,
        'event reward: ' || e.slug, v_key, null,
        jsonb_build_object('event_id', e.id, 'event_slug', e.slug)
      );

      insert into public.collection_event_grants (
        event_id, user_id, collection_item_id, ownership_id, grant_event_id, rule_snapshot
      ) values (
        e.id, p_user, rw.collection_item_id,
        nullif(v_g->>'ownership_id', '')::uuid,
        (v_g->>'grant_id')::uuid,
        v_snapshot
      )
      on conflict (event_id, user_id, collection_item_id) do nothing;

      if found then
        v_new := v_new + 1;
        v_granted := v_granted || jsonb_build_array(jsonb_build_object(
          'item_id', rw.collection_item_id,
          'grant_id', v_g->>'grant_id',
          'ownership_id', v_g->>'ownership_id'
        ));
      end if;
    exception when others then
      -- sub-transaction rolled back (no partial reward). Retry through outbox.
      v_failed := v_failed + 1;
      perform public.collection_enqueue_job(
        'evaluate_events',
        jsonb_build_object('user_id', p_user, 'event_id', p_event, 'trigger', 'grant-retry'),
        'eval-ev:' || p_user::text || ':' || p_event::text,
        30
      );
    end;
  end loop;

  if v_new > 0 then
    begin
      insert into public.user_notifications(user_id, kind, title, body)
      values (p_user, 'collection', 'ได้รับของสะสมจากกิจกรรม', left(e.name, 1800));
    exception when others then
      perform public.collection_enqueue_job(
        'notify_achievement',
        jsonb_build_object(
          'user_id', p_user,
          'kind', 'collection',
          'title', 'ได้รับของสะสมจากกิจกรรม',
          'body', left(e.name, 1800)
        ),
        'notify-ev:' || e.id::text || ':' || p_user::text,
        0
      );
    end;
  end if;

  return jsonb_build_object(
    'ok', true,
    'event_id', e.id,
    'new_grants', v_new,
    'granted', v_granted,
    'skipped', v_skipped,
    'failed', v_failed
  );
end;
$$;

revoke all on function public.collection_event_apply_grants(uuid, uuid, jsonb)
  from public, anon, authenticated, service_role;

-- ── Evaluate events for a user ──────────────────────────────────────────────
-- Callable by: the user, a superadmin, or trusted backend (auth.uid() is null, e.g. outbox worker).
create or replace function public.collection_evaluate_events_for_user(
  p_user uuid default null,
  p_trigger text default 'manual',
  p_event uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := coalesce(p_user, auth.uid());
  e record;
  v_prog jsonb;
  v_res jsonb;
  v_checked integer := 0;
  v_results jsonb := '[]'::jsonb;
begin
  if uid is null then
    raise exception 'UNAUTHORIZED';
  end if;
  if auth.uid() is not null and auth.uid() <> uid and not public.is_admin('superadmin') then
    raise exception 'FORBIDDEN';
  end if;

  if not public.collection_events_enabled() then
    return jsonb_build_object('ok', false, 'reason', 'DISABLED');
  end if;

  perform 1 from public.profiles where id = uid and status = 'active';
  if not found then
    return jsonb_build_object('ok', false, 'reason', 'ACCOUNT_UNAVAILABLE');
  end if;

  for e in
    select ev.id
    from public.collection_events ev
    where ev.status in ('scheduled', 'active', 'ended')
      and ev.visibility in ('public', 'unlisted')
      and ev.starts_at <= now()
      and coalesce(ev.claim_ends_at, ev.ends_at) >= now()
      and (p_event is null or ev.id = p_event)
      and (
        ev.participation_mode = 'auto_tracking'
        or exists (
          select 1 from public.collection_event_participation pt
          where pt.event_id = ev.id and pt.user_id = uid
        )
      )
      -- skip events where the user already holds every reward
      and exists (
        select 1 from public.collection_event_rewards rw
        where rw.event_id = ev.id
          and not exists (
            select 1 from public.collection_event_grants g
            where g.event_id = ev.id and g.user_id = uid and g.collection_item_id = rw.collection_item_id
          )
      )
    order by ev.starts_at
  loop
    v_checked := v_checked + 1;
    begin
      v_prog := public.collection_event_progress_internal(uid, e.id);
      if coalesce((v_prog->>'eligible')::boolean, false) then
        v_res := public.collection_event_apply_grants(uid, e.id, v_prog);
        v_results := v_results || jsonb_build_array(jsonb_build_object('event_id', e.id, 'result', v_res));
      end if;
    exception when others then
      perform public.collection_enqueue_job(
        'evaluate_events',
        jsonb_build_object('user_id', uid, 'event_id', e.id, 'trigger', coalesce(p_trigger, 'manual')),
        'eval-ev:' || uid::text || ':' || e.id::text,
        30
      );
    end;
  end loop;

  return jsonb_build_object(
    'ok', true,
    'checked', v_checked,
    'results', v_results,
    'trigger', coalesce(p_trigger, 'manual')
  );
end;
$$;

revoke all on function public.collection_evaluate_events_for_user(uuid, text, uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.collection_evaluate_events_for_user(uuid, text, uuid) to authenticated, service_role;

-- ── Public JSON shaping ─────────────────────────────────────────────────────
create or replace function public.collection_event_to_json(
  p_event public.collection_events,
  p_user uuid default null,
  p_detail boolean default false
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v jsonb;
begin
  v := jsonb_build_object(
    'id', p_event.id,
    'slug', p_event.slug,
    'name', p_event.name,
    'description', p_event.description,
    'banner_object_path', p_event.banner_object_path,
    'thumbnail_object_path', p_event.thumbnail_object_path,
    'event_type', p_event.event_type,
    'starts_at', p_event.starts_at,
    'ends_at', p_event.ends_at,
    'claim_ends_at', coalesce(p_event.claim_ends_at, p_event.ends_at),
    'target_audience', p_event.target_audience,
    'participation_mode', p_event.participation_mode,
    'visibility', p_event.visibility,
    'status', p_event.status,
    'effective_status', public.collection_event_effective_status(p_event.status, p_event.starts_at, p_event.ends_at),
    'related_category_slug', p_event.related_category_slug,
    'related_author_id', p_event.related_author_id,
    'related_work_id', p_event.related_work_id,
    'display_timezone', 'Asia/Bangkok',
    'server_now', now()
  );

  v := v || jsonb_build_object('rewards', coalesce((
    select jsonb_agg(jsonb_build_object(
      'item_id', i.id,
      'slug', i.slug,
      'name', i.name,
      'item_type', i.item_type,
      'rarity', i.rarity,
      'is_limited', (r.is_limited or i.is_limited),
      'sort_order', r.sort_order,
      'preview_object_path', i.preview_object_path,
      'thumbnail_object_path', i.thumbnail_object_path
    ) order by r.sort_order, i.name)
    from public.collection_event_rewards r
    join public.collection_items i on i.id = r.collection_item_id
    where r.event_id = p_event.id
      and i.visibility = 'public'
      and i.review_status = 'approved'
      and i.asset_status <> 'revoked_display'
  ), '[]'::jsonb));

  if p_user is not null then
    v := v || jsonb_build_object(
      'my_opted_in', exists (
        select 1 from public.collection_event_participation pt
        where pt.event_id = p_event.id and pt.user_id = p_user
      ),
      'my_grant_count', (
        select count(*) from public.collection_event_grants g
        where g.event_id = p_event.id and g.user_id = p_user
      )
    );
  end if;

  if p_detail then
    v := v || jsonb_build_object('rules', coalesce((
      select jsonb_agg(jsonb_build_object(
        'rule_id', r.id,
        'rule_type', r.rule_type,
        'target_value', r.target_value,
        'category_slug', r.category_slug,
        'author_id', r.author_id,
        'work_id', r.work_id,
        'rule_version', r.rule_version
      ) order by r.sort_order, r.created_at, r.id)
      from public.collection_event_rules r
      where r.event_id = p_event.id
    ), '[]'::jsonb));
  end if;

  return v;
end;
$$;

revoke all on function public.collection_event_to_json(public.collection_events, uuid, boolean)
  from public, anon, authenticated, service_role;

-- ── Public RPCs ─────────────────────────────────────────────────────────────
create or replace function public.collection_list_events(
  p_status text default null,
  p_limit integer default 50,
  p_offset integer default 0
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  v_status text := nullif(lower(trim(coalesce(p_status, ''))), '');
begin
  if not public.collection_events_enabled() then
    return '[]'::jsonb;
  end if;
  if v_status is not null and v_status not in ('active', 'scheduled', 'ended') then
    raise exception 'INVALID_STATUS';
  end if;

  return coalesce((
    select jsonb_agg(x.j order by x.rank_a, x.rank_b)
    from (
      select
        public.collection_event_to_json(e, uid, false) as j,
        case public.collection_event_effective_status(e.status, e.starts_at, e.ends_at)
          when 'active' then 0 when 'scheduled' then 1 else 2 end as rank_a,
        case
          when public.collection_event_effective_status(e.status, e.starts_at, e.ends_at) = 'ended'
            then -extract(epoch from e.ends_at)
          else extract(epoch from e.starts_at)
        end as rank_b
      from public.collection_events e
      where e.visibility = 'public'
        and e.status in ('scheduled', 'active', 'ended')
        and (v_status is null
             or public.collection_event_effective_status(e.status, e.starts_at, e.ends_at) = v_status)
      order by rank_a, rank_b
      limit greatest(1, least(coalesce(p_limit, 50), 100))
      offset greatest(coalesce(p_offset, 0), 0)
    ) x
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.collection_list_events(text, integer, integer) from public, anon, authenticated, service_role;
grant execute on function public.collection_list_events(text, integer, integer) to anon, authenticated;

create or replace function public.collection_get_event(p_slug text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  e public.collection_events%rowtype;
  v jsonb;
  v_admin boolean := public.is_admin();
begin
  select * into e from public.collection_events where slug = lower(trim(coalesce(p_slug, '')));
  if not found then
    raise exception 'EVENT_NOT_FOUND';
  end if;
  if not v_admin and not (
    public.collection_events_enabled()
    and e.visibility in ('public', 'unlisted')
    and e.status in ('scheduled', 'active', 'ended')
  ) then
    raise exception 'EVENT_NOT_FOUND';
  end if;

  v := public.collection_event_to_json(e, uid, true);
  if uid is not null then
    v := v || jsonb_build_object('my_progress', public.collection_event_progress_internal(uid, e.id));
  end if;
  return v;
end;
$$;

revoke all on function public.collection_get_event(text) from public, anon, authenticated, service_role;
grant execute on function public.collection_get_event(text) to anon, authenticated;

create or replace function public.collection_opt_in_event(p_event uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  e public.collection_events%rowtype;
  v_new boolean := false;
begin
  if uid is null then
    raise exception 'UNAUTHORIZED';
  end if;
  if not public.collection_events_enabled() then
    raise exception 'EVENTS_DISABLED';
  end if;

  perform 1 from public.profiles where id = uid and status = 'active';
  if not found then
    raise exception 'ACCOUNT_UNAVAILABLE';
  end if;

  select * into e
  from public.collection_events
  where id = p_event
    and visibility in ('public', 'unlisted')
    and status in ('scheduled', 'active');
  if not found then
    raise exception 'EVENT_NOT_FOUND';
  end if;
  if e.participation_mode <> 'opt_in' then
    raise exception 'NOT_OPT_IN_EVENT';
  end if;
  if now() >= e.ends_at then
    raise exception 'EVENT_ENDED';
  end if;
  if e.target_audience = 'creator' and not exists (
    select 1 from public.authors a where a.user_id = uid and a.status = 'approved'
  ) then
    raise exception 'AUDIENCE_MISMATCH';
  end if;

  insert into public.collection_event_participation (event_id, user_id, source)
  values (e.id, uid, 'user')
  on conflict (event_id, user_id) do nothing;
  v_new := found;

  begin
    perform public.collection_enqueue_job(
      'evaluate_events',
      jsonb_build_object('user_id', uid, 'event_id', e.id, 'trigger', 'opt_in'),
      'eval-ev:' || uid::text || ':' || e.id::text,
      0
    );
  exception when others then
    null;
  end;

  return jsonb_build_object(
    'ok', true,
    'event_id', e.id,
    'opted_in', true,
    'newly_opted_in', v_new,
    'progress', public.collection_event_progress_internal(uid, e.id)
  );
end;
$$;

revoke all on function public.collection_opt_in_event(uuid) from public, anon, authenticated, service_role;
grant execute on function public.collection_opt_in_event(uuid) to authenticated;

create or replace function public.collection_event_progress(p_event uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  e public.collection_events%rowtype;
begin
  if uid is null then
    raise exception 'UNAUTHORIZED';
  end if;
  select * into e from public.collection_events where id = p_event;
  if not found then
    raise exception 'EVENT_NOT_FOUND';
  end if;
  if not public.is_admin() and not (
    public.collection_events_enabled()
    and e.visibility in ('public', 'unlisted')
    and e.status in ('scheduled', 'active', 'ended')
  ) then
    raise exception 'EVENT_NOT_FOUND';
  end if;
  return public.collection_event_progress_internal(uid, e.id);
end;
$$;

revoke all on function public.collection_event_progress(uuid) from public, anon, authenticated, service_role;
grant execute on function public.collection_event_progress(uuid) to authenticated;

-- ── Admin RPCs ──────────────────────────────────────────────────────────────
create or replace function public.admin_upsert_event(
  p_event_id uuid default null,
  p_patch jsonb default '{}'::jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid := coalesce(p_event_id, gen_random_uuid());
  v_old public.collection_events%rowtype;
  v_exists boolean;
  v_eff text;
  v_has_activity boolean := false;
  v_slug text;
  v_name text;
  v_desc text;
  v_banner text;
  v_thumb text;
  v_type text;
  v_starts timestamptz;
  v_ends timestamptz;
  v_claim timestamptz;
  v_aud text;
  v_mode text;
  v_vis text;
  v_cat text;
  v_author uuid;
  v_work uuid;
  v_meta jsonb;
  v_ver integer;
  v_r jsonb;
  v_rtype text;
  v_target numeric;
  v_order integer := 0;
  v_item uuid;
  v_row public.collection_events%rowtype;
begin
  if not public.is_admin('superadmin') then
    raise exception 'FORBIDDEN';
  end if;
  if p_patch is null or jsonb_typeof(p_patch) <> 'object' then
    raise exception 'INVALID_PATCH';
  end if;

  select * into v_old from public.collection_events where id = v_id for update;
  v_exists := found;
  if p_event_id is not null and not v_exists then
    raise exception 'EVENT_NOT_FOUND';
  end if;

  v_slug := lower(trim(coalesce(p_patch->>'slug', v_old.slug, '')));
  v_name := trim(coalesce(p_patch->>'name', v_old.name, ''));
  v_desc := coalesce(p_patch->>'description', v_old.description, '');
  v_banner := case when p_patch ? 'banner_object_path'
    then nullif(trim(coalesce(p_patch->>'banner_object_path', '')), '') else v_old.banner_object_path end;
  v_thumb := case when p_patch ? 'thumbnail_object_path'
    then nullif(trim(coalesce(p_patch->>'thumbnail_object_path', '')), '') else v_old.thumbnail_object_path end;
  v_type := lower(trim(coalesce(p_patch->>'event_type', v_old.event_type, '')));
  v_starts := case when p_patch ? 'starts_at'
    then nullif(p_patch->>'starts_at', '')::timestamptz else v_old.starts_at end;
  v_ends := case when p_patch ? 'ends_at'
    then nullif(p_patch->>'ends_at', '')::timestamptz else v_old.ends_at end;
  v_claim := case when p_patch ? 'claim_ends_at'
    then nullif(p_patch->>'claim_ends_at', '')::timestamptz else v_old.claim_ends_at end;
  v_aud := lower(trim(coalesce(p_patch->>'target_audience', v_old.target_audience, 'all')));
  v_mode := lower(trim(coalesce(p_patch->>'participation_mode', v_old.participation_mode, 'auto_tracking')));
  v_vis := lower(trim(coalesce(p_patch->>'visibility', v_old.visibility, 'public')));
  v_cat := case when p_patch ? 'related_category_slug'
    then nullif(lower(trim(coalesce(p_patch->>'related_category_slug', ''))), '') else v_old.related_category_slug end;
  v_author := case when p_patch ? 'related_author_id'
    then nullif(p_patch->>'related_author_id', '')::uuid else v_old.related_author_id end;
  v_work := case when p_patch ? 'related_work_id'
    then nullif(p_patch->>'related_work_id', '')::uuid else v_old.related_work_id end;
  v_meta := coalesce(p_patch->'metadata', v_old.metadata, '{}'::jsonb);

  if v_slug !~ '^[a-z0-9][a-z0-9-]{1,159}$' then raise exception 'INVALID_SLUG'; end if;
  if v_name = '' or length(v_name) > 160 then raise exception 'NAME_REQUIRED'; end if;
  if v_type not in ('website_launch', 'anniversary', 'seasonal', 'genre_reading',
                    'canvas_celebration', 'creator_collaboration', 'community_celebration', 'special_collection') then
    raise exception 'INVALID_EVENT_TYPE';
  end if;
  if v_aud not in ('all', 'reader', 'creator', 'supporter') then raise exception 'INVALID_AUDIENCE'; end if;
  if v_mode not in ('auto_tracking', 'opt_in') then raise exception 'INVALID_PARTICIPATION_MODE'; end if;
  if v_vis not in ('public', 'unlisted', 'hidden') then raise exception 'INVALID_VISIBILITY'; end if;
  if v_starts is null or v_ends is null then raise exception 'DATES_REQUIRED'; end if;
  if v_ends <= v_starts then raise exception 'INVALID_WINDOW'; end if;
  if v_claim is not null and v_claim < v_ends then raise exception 'INVALID_CLAIM_WINDOW'; end if;
  if v_banner ~ '(^/|\.\.)' or v_thumb ~ '(^/|\.\.)' then raise exception 'INVALID_PATH'; end if;
  if exists (select 1 from public.collection_events x where x.slug = v_slug and x.id <> v_id) then
    raise exception 'SLUG_TAKEN';
  end if;

  if v_exists then
    v_eff := public.collection_event_effective_status(v_old.status, v_old.starts_at, v_old.ends_at);
    v_has_activity := exists (select 1 from public.collection_event_participation where event_id = v_id)
      or exists (select 1 from public.collection_event_grants where event_id = v_id);

    if v_old.status in ('cancelled', 'archived') then
      raise exception 'EVENT_FROZEN';
    end if;
    if v_eff = 'ended' and (v_starts is distinct from v_old.starts_at or v_ends is distinct from v_old.ends_at) then
      raise exception 'EVENT_ENDED_LOCKED';
    end if;
    if (v_eff in ('active', 'ended') or v_has_activity)
       and (v_starts is distinct from v_old.starts_at
            or v_type is distinct from v_old.event_type
            or v_mode is distinct from v_old.participation_mode) then
      raise exception 'EVENT_STARTED_LOCKED';
    end if;
    if v_eff = 'active' and v_ends <= now() then
      raise exception 'INVALID_WINDOW';
    end if;
    if (p_patch ? 'rules' or p_patch ? 'rewards')
       and (v_eff in ('active', 'ended')
            or exists (select 1 from public.collection_event_grants where event_id = v_id)) then
      raise exception 'RULES_LOCKED';
    end if;
  end if;

  insert into public.collection_events (
    id, slug, name, description, banner_object_path, thumbnail_object_path, event_type,
    starts_at, ends_at, claim_ends_at, target_audience, participation_mode, visibility, status,
    related_category_slug, related_author_id, related_work_id, metadata, created_by, updated_at
  ) values (
    v_id, v_slug, v_name, v_desc, v_banner, v_thumb, v_type,
    v_starts, v_ends, v_claim, v_aud, v_mode, v_vis, 'draft',
    v_cat, v_author, v_work, v_meta, auth.uid(), now()
  )
  on conflict (id) do update
  set slug = excluded.slug,
      name = excluded.name,
      description = excluded.description,
      banner_object_path = excluded.banner_object_path,
      thumbnail_object_path = excluded.thumbnail_object_path,
      event_type = excluded.event_type,
      starts_at = excluded.starts_at,
      ends_at = excluded.ends_at,
      claim_ends_at = excluded.claim_ends_at,
      target_audience = excluded.target_audience,
      participation_mode = excluded.participation_mode,
      visibility = excluded.visibility,
      related_category_slug = excluded.related_category_slug,
      related_author_id = excluded.related_author_id,
      related_work_id = excluded.related_work_id,
      metadata = excluded.metadata,
      updated_at = now()
  returning * into v_row;

  if p_patch ? 'rules' then
    if jsonb_typeof(p_patch->'rules') <> 'array' then
      raise exception 'RULES_MUST_BE_ARRAY';
    end if;
    v_ver := coalesce((select max(rule_version) from public.collection_event_rules where event_id = v_id), 0) + 1;
    delete from public.collection_event_rules where event_id = v_id;
    v_order := 0;
    for v_r in select value from jsonb_array_elements(p_patch->'rules') loop
      v_rtype := lower(trim(coalesce(v_r->>'rule_type', '')));
      if v_rtype not in ('qualified_reads', 'qualified_distinct_works', 'paid_unlock_count', 'tip_count',
                         'paid_gold_spent', 'follow_creator', 'bookshelf_add', 'opt_in') then
        raise exception 'INVALID_RULE_TYPE';
      end if;
      v_target := case when v_rtype = 'opt_in' then 1
        else coalesce(nullif(v_r->>'target_value', '')::numeric, 1) end;
      if v_target <= 0 then raise exception 'INVALID_TARGET'; end if;
      if v_rtype = 'follow_creator' and nullif(v_r->>'author_id', '') is null then
        raise exception 'RULE_AUTHOR_REQUIRED';
      end if;
      v_order := v_order + 1;
      insert into public.collection_event_rules (
        event_id, rule_type, target_value, category_slug, author_id, work_id, rule_version, sort_order
      ) values (
        v_id, v_rtype, v_target,
        nullif(lower(trim(coalesce(v_r->>'category_slug', ''))), ''),
        nullif(v_r->>'author_id', '')::uuid,
        nullif(v_r->>'work_id', '')::uuid,
        coalesce(nullif(v_r->>'rule_version', '')::integer, v_ver),
        coalesce(nullif(v_r->>'sort_order', '')::integer, v_order)
      );
    end loop;
  end if;

  if p_patch ? 'rewards' then
    if jsonb_typeof(p_patch->'rewards') <> 'array' then
      raise exception 'REWARDS_MUST_BE_ARRAY';
    end if;
    delete from public.collection_event_rewards where event_id = v_id;
    v_order := 0;
    for v_r in select value from jsonb_array_elements(p_patch->'rewards') loop
      v_item := nullif(v_r->>'collection_item_id', '')::uuid;
      if v_item is null or not exists (select 1 from public.collection_items where id = v_item) then
        raise exception 'ITEM_NOT_FOUND';
      end if;
      v_order := v_order + 1;
      insert into public.collection_event_rewards (event_id, collection_item_id, sort_order, is_limited)
      values (
        v_id, v_item,
        coalesce(nullif(v_r->>'sort_order', '')::integer, v_order),
        coalesce((v_r->>'is_limited')::boolean, false)
      )
      on conflict (event_id, collection_item_id) do update
      set sort_order = excluded.sort_order, is_limited = excluded.is_limited;
    end loop;
  end if;

  -- A published (scheduled/active) event must stay publishable after edits.
  if v_exists and v_old.status in ('scheduled', 'active') then
    if not exists (select 1 from public.collection_event_rewards where event_id = v_id) then
      raise exception 'REWARDS_REQUIRED';
    end if;
    if v_row.participation_mode = 'auto_tracking'
       and not exists (select 1 from public.collection_event_rules where event_id = v_id) then
      raise exception 'RULES_REQUIRED';
    end if;
  end if;

  insert into public.audit_log(actor_id, action, target_table, target_id, after_data)
  values (auth.uid(), 'ADMIN_UPSERT_COLLECTION_EVENT', 'collection_events', v_id::text, to_jsonb(v_row));

  return to_jsonb(v_row) || jsonb_build_object(
    'effective_status', public.collection_event_effective_status(v_row.status, v_row.starts_at, v_row.ends_at),
    'rules', coalesce((
      select jsonb_agg(to_jsonb(r) order by r.sort_order, r.created_at, r.id)
      from public.collection_event_rules r where r.event_id = v_id
    ), '[]'::jsonb),
    'rewards', coalesce((
      select jsonb_agg(to_jsonb(w) order by w.sort_order, w.created_at, w.id)
      from public.collection_event_rewards w where w.event_id = v_id
    ), '[]'::jsonb)
  );
end;
$$;

revoke all on function public.admin_upsert_event(uuid, jsonb) from public, anon, authenticated, service_role;
grant execute on function public.admin_upsert_event(uuid, jsonb) to authenticated;

create or replace function public.admin_set_event_status(
  p_event uuid,
  p_status text,
  p_reason text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  e public.collection_events%rowtype;
  v_to text := lower(trim(coalesce(p_status, '')));
  v_reason text := nullif(trim(coalesce(p_reason, '')), '');
  v_ok boolean := false;
  v_has_activity boolean;
  v_path text;
  v_new_ends timestamptz;
  v_new_claim timestamptz;
begin
  if not public.is_admin('superadmin') then
    raise exception 'FORBIDDEN';
  end if;
  if v_to not in ('draft', 'scheduled', 'active', 'ended', 'cancelled', 'archived') then
    raise exception 'INVALID_STATUS';
  end if;

  select * into strict e from public.collection_events where id = p_event for update;
  if e.status = v_to then
    return to_jsonb(e) || jsonb_build_object('noop', true);
  end if;

  v_has_activity := exists (select 1 from public.collection_event_participation where event_id = e.id)
    or exists (select 1 from public.collection_event_grants where event_id = e.id);

  v_ok := case e.status
    when 'draft' then v_to in ('scheduled', 'cancelled', 'archived')
    when 'scheduled' then v_to in ('draft', 'active', 'ended', 'cancelled')
    when 'active' then v_to in ('ended', 'cancelled')
    when 'ended' then v_to in ('archived')
    when 'cancelled' then v_to in ('archived', 'draft')
    else false
  end;
  if not v_ok then
    raise exception 'INVALID_TRANSITION';
  end if;
  if v_to = 'draft' and v_has_activity then
    raise exception 'EVENT_HAS_ACTIVITY';
  end if;

  -- Publish gate
  if v_to in ('scheduled', 'active') then
    if e.ends_at <= now() then raise exception 'EVENT_ALREADY_ENDED'; end if;
    if v_to = 'active' and now() < e.starts_at then raise exception 'NOT_STARTED'; end if;
    if not exists (select 1 from public.collection_event_rewards where event_id = e.id) then
      raise exception 'REWARDS_REQUIRED';
    end if;
    if exists (
      select 1
      from public.collection_event_rewards r
      join public.collection_items i on i.id = r.collection_item_id
      where r.event_id = e.id
        and (i.review_status <> 'approved' or i.asset_status = 'revoked_display')
    ) then
      raise exception 'REWARD_ITEM_NOT_APPROVED';
    end if;
    if e.participation_mode = 'auto_tracking'
       and not exists (select 1 from public.collection_event_rules where event_id = e.id) then
      raise exception 'RULES_REQUIRED';
    end if;
    foreach v_path in array array[e.banner_object_path, e.thumbnail_object_path] loop
      if v_path is not null then
        if (storage.foldername(v_path))[1] not in ('published', 'thumbs', 'previews') then
          raise exception 'ASSET_PATH_NOT_PUBLIC';
        end if;
        if not public.collection_require_validated_asset(v_path) then
          raise exception 'ASSET_NOT_SERVER_VALIDATED';
        end if;
      end if;
    end loop;
  end if;

  v_new_ends := e.ends_at;
  v_new_claim := e.claim_ends_at;

  if v_to = 'ended' and now() < e.ends_at then
    if v_reason is null or length(v_reason) < 3 then raise exception 'REASON_REQUIRED'; end if;
    if now() <= e.starts_at then raise exception 'USE_CANCEL_BEFORE_START'; end if;
    -- keep users' claim window intact when ending early
    v_new_claim := coalesce(e.claim_ends_at, e.ends_at);
    v_new_ends := now();
  end if;
  if v_to = 'cancelled' and (v_reason is null or length(v_reason) < 3) then
    raise exception 'REASON_REQUIRED';
  end if;

  update public.collection_events
  set status = v_to,
      status_reason = coalesce(v_reason, status_reason),
      ends_at = v_new_ends,
      claim_ends_at = v_new_claim,
      updated_at = now()
  where id = e.id
  returning * into e;

  insert into public.audit_log(actor_id, action, target_table, target_id, after_data)
  values (auth.uid(), 'ADMIN_SET_COLLECTION_EVENT_STATUS', 'collection_events', e.id::text,
    jsonb_build_object('status', e.status, 'reason', v_reason));

  return to_jsonb(e) || jsonb_build_object(
    'effective_status', public.collection_event_effective_status(e.status, e.starts_at, e.ends_at)
  );
end;
$$;

revoke all on function public.admin_set_event_status(uuid, text, text) from public, anon, authenticated, service_role;
grant execute on function public.admin_set_event_status(uuid, text, text) to authenticated;

create or replace function public.admin_list_events(
  p_status text default null,
  p_query text default null,
  p_event uuid default null,
  p_limit integer default 100,
  p_offset integer default 0
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_q text := nullif(trim(coalesce(p_query, '')), '');
  v_status text := nullif(lower(trim(coalesce(p_status, ''))), '');
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN';
  end if;

  return coalesce((
    select jsonb_agg(x.j order by x.sort_ts desc)
    from (
      select
        to_jsonb(e) || jsonb_build_object(
          'effective_status', public.collection_event_effective_status(e.status, e.starts_at, e.ends_at),
          'participant_count', (select count(*) from public.collection_event_participation pt where pt.event_id = e.id),
          'grant_count', (select count(*) from public.collection_event_grants g where g.event_id = e.id),
          'rule_count', (select count(*) from public.collection_event_rules r where r.event_id = e.id),
          'reward_count', (select count(*) from public.collection_event_rewards w where w.event_id = e.id)
        ) || case when p_event is not null then jsonb_build_object(
          'rules', coalesce((
            select jsonb_agg(to_jsonb(r) order by r.sort_order, r.created_at, r.id)
            from public.collection_event_rules r where r.event_id = e.id), '[]'::jsonb),
          'rewards', coalesce((
            select jsonb_agg(to_jsonb(w) order by w.sort_order, w.created_at, w.id)
            from public.collection_event_rewards w where w.event_id = e.id), '[]'::jsonb)
        ) else '{}'::jsonb end as j,
        e.starts_at as sort_ts
      from public.collection_events e
      where (p_event is null or e.id = p_event)
        and (v_status is null or e.status = v_status)
        and (v_q is null or e.slug ilike '%' || v_q || '%' or e.name ilike '%' || v_q || '%')
      order by e.starts_at desc
      limit greatest(1, least(coalesce(p_limit, 100), 300))
      offset greatest(coalesce(p_offset, 0), 0)
    ) x
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.admin_list_events(text, text, uuid, integer, integer) from public, anon, authenticated, service_role;
grant execute on function public.admin_list_events(text, text, uuid, integer, integer) to authenticated;

-- Bookkeeping only (phase labels are derived from now()); safe for cron / service_role.
create or replace function public.collection_events_sync_status()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  n_active integer := 0;
  n_ended integer := 0;
begin
  if auth.uid() is not null and not public.is_admin('superadmin') then
    raise exception 'FORBIDDEN';
  end if;

  update public.collection_events
  set status = 'active', updated_at = now()
  where status = 'scheduled' and starts_at <= now() and ends_at > now();
  get diagnostics n_active = row_count;

  update public.collection_events
  set status = 'ended', updated_at = now()
  where status in ('scheduled', 'active') and ends_at <= now();
  get diagnostics n_ended = row_count;

  return jsonb_build_object('activated', n_active, 'ended', n_ended);
end;
$$;

revoke all on function public.collection_events_sync_status() from public, anon, authenticated, service_role;
grant execute on function public.collection_events_sync_status() to authenticated, service_role;

-- ── Outbox processor: add evaluate_events handler (copy of 0092 + 1 branch) ─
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
  if auth.uid() is not null and not public.is_admin('superadmin') then
    raise exception 'FORBIDDEN';
  end if;

  for job in
    select * from public.collection_job_outbox
    where status in ('pending', 'failed') and next_run_at <= now()
    order by created_at
    limit greatest(1, least(coalesce(p_limit, 50), 200))
    for update skip locked
  loop
    processed := processed + 1;
    update public.collection_job_outbox
    set status='running', attempts=attempts+1, claimed_by=left(coalesce(p_worker,'rpc'),120),
        claimed_at=now(), updated_at=now()
    where id=job.id;
    begin
      if job.kind = 'grant_achievement_rewards' then
        gres := public.collection_apply_achievement_grant(
          (job.payload->>'user_id')::uuid, (job.payload->>'achievement_id')::uuid, 'outbox-retry:'||job.id::text);
      elsif job.kind = 'evaluate_achievements' then
        gres := public.collection_evaluate_user_achievements(
          (job.payload->>'user_id')::uuid, coalesce(job.payload->>'trigger','outbox'),
          coalesce((job.payload->>'force')::boolean, false));
      elsif job.kind = 'evaluate_creator_rewards' then
        gres := public.collection_evaluate_creator_rewards_for_user(
          (job.payload->>'user_id')::uuid, coalesce(job.payload->>'trigger','outbox'));
      elsif job.kind = 'evaluate_events' then
        gres := public.collection_evaluate_events_for_user(
          (job.payload->>'user_id')::uuid, coalesce(job.payload->>'trigger','outbox'),
          nullif(job.payload->>'event_id','')::uuid);
      elsif job.kind = 'recompute_affinity' then
        gres := public.collection_recompute_category_affinity(
          (job.payload->>'user_id')::uuid, (job.payload->>'year')::int, (job.payload->>'month')::int);
      elsif job.kind = 'recompute_genre_counts' then
        gres := public.collection_recompute_genre_achievement_counts((job.payload->>'user_id')::uuid);
      elsif job.kind = 'notify_achievement' then
        insert into public.user_notifications(user_id, kind, title, body)
        values (
          (job.payload->>'user_id')::uuid,
          coalesce(nullif(job.payload->>'kind',''), 'achievement'),
          coalesce(job.payload->>'title', 'ปลดล็อกความสำเร็จ'),
          coalesce(job.payload->>'body', job.payload->>'title', 'Achievement')
        );
        gres := jsonb_build_object('ok', true);
      else
        raise exception 'UNKNOWN_KIND:%', job.kind;
      end if;
      update public.collection_job_outbox
      set status='done', last_error=null, finished_at=now(), updated_at=now() where id=job.id;
      ok_count := ok_count + 1;
    exception when others then
      backoff_secs := least(3600, (2 ^ least(job.attempts, 10)) * 15);
      if job.attempts + 1 >= 8 then
        update public.collection_job_outbox
        set status='dead', last_error=sqlerrm, finished_at=now(), updated_at=now() where id=job.id;
        dead_count := dead_count + 1;
      else
        update public.collection_job_outbox
        set status='failed', last_error=sqlerrm,
            next_run_at=now()+make_interval(secs=>backoff_secs), updated_at=now()
        where id=job.id;
      end if;
    end;
  end loop;
  return jsonb_build_object('processed', processed, 'ok', ok_count, 'dead', dead_count, 'worker', coalesce(p_worker,'rpc'));
end;
$$;

revoke all on function public.collection_process_outbox(integer, text) from public, anon, authenticated, service_role;
grant execute on function public.collection_process_outbox(integer, text) to service_role;

-- ── Evaluate hook: copy of 0092 + deferred events enqueue (never fails the caller) ─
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
  if not found then return; end if;

  if coalesce(s.achievements_enabled, true) then
    if coalesce(s.achievements_auto_grant, false) then
      begin
        perform public.collection_evaluate_user_achievements(p_user, p_trigger, false);
      exception when others then
        perform public.collection_enqueue_job(
          'evaluate_achievements',
          jsonb_build_object('user_id', p_user, 'trigger', p_trigger, 'force', p_force),
          'eval:' || p_user::text || ':' || p_trigger, 0
        );
      end;
    else
      perform public.collection_enqueue_job(
        'evaluate_achievements',
        jsonb_build_object('user_id', p_user, 'trigger', p_trigger, 'force', p_force, 'deferred', true),
        'eval:' || p_user::text || ':' || p_trigger, 0
      );
    end if;
  end if;

  if coalesce(s.creator_rewards_enabled, false) then
    begin
      perform public.collection_evaluate_creator_rewards_for_user(p_user, p_trigger);
    exception when others then
      perform public.collection_enqueue_job(
        'evaluate_creator_rewards',
        jsonb_build_object('user_id', p_user, 'trigger', p_trigger),
        'eval-cr:' || p_user::text || ':' || p_trigger, 0
      );
    end;
  end if;

  -- Events: only enqueue a deduped, delayed job when a claimable event exists. Never inline, never raises.
  if coalesce(s.events_enabled, false) and coalesce(s.collection_enabled, false) then
    begin
      if exists (
        select 1 from public.collection_events ev
        where ev.status in ('scheduled', 'active', 'ended')
          and ev.visibility in ('public', 'unlisted')
          and ev.starts_at <= now()
          and coalesce(ev.claim_ends_at, ev.ends_at) >= now()
      ) then
        perform public.collection_enqueue_job(
          'evaluate_events',
          jsonb_build_object('user_id', p_user, 'trigger', p_trigger),
          'eval-ev:' || p_user::text,
          20
        );
      end if;
    exception when others then
      null;
    end;
  end if;
end;
$$;

-- ── Supporter cosmetic bridge ───────────────────────────────────────────────
-- Catalog items for supporter milestones (idempotent; admin edits to existing rows are preserved).
insert into public.collection_items (
  id, slug, name, description, item_type, rarity, is_limited, source_kind, visibility,
  review_status, distribution_status, asset_status, metadata, created_at, updated_at
)
values
  (public.collection_stable_uuid('supporter-milestone-bronze'), 'supporter-milestone-bronze',
   'ตราผู้สนับสนุน Bronze', 'ของสะสมประจำหมุดหมายผู้สนับสนุนระดับ Bronze (ผูกกับสถานะเดิม ไม่ใช่การซื้อ)',
   'achievement_badge', 'uncommon', false, 'supporter', 'public', 'approved', 'ended', 'equippable',
   jsonb_build_object('supporter_rank', 'bronze'), now(), now()),
  (public.collection_stable_uuid('supporter-milestone-silver'), 'supporter-milestone-silver',
   'ตราผู้สนับสนุน Silver', 'ของสะสมประจำหมุดหมายผู้สนับสนุนระดับ Silver (ผูกกับสถานะเดิม ไม่ใช่การซื้อ)',
   'achievement_badge', 'rare', false, 'supporter', 'public', 'approved', 'ended', 'equippable',
   jsonb_build_object('supporter_rank', 'silver'), now(), now()),
  (public.collection_stable_uuid('supporter-milestone-gold'), 'supporter-milestone-gold',
   'ตราผู้สนับสนุน Gold', 'ของสะสมประจำหมุดหมายผู้สนับสนุนระดับ Gold (ผูกกับสถานะเดิม ไม่ใช่การซื้อ)',
   'achievement_badge', 'epic', false, 'supporter', 'public', 'approved', 'ended', 'equippable',
   jsonb_build_object('supporter_rank', 'gold'), now(), now()),
  (public.collection_stable_uuid('supporter-milestone-platinum'), 'supporter-milestone-platinum',
   'ตราผู้สนับสนุน Platinum', 'ของสะสมประจำหมุดหมายผู้สนับสนุนระดับ Platinum (ผูกกับสถานะเดิม ไม่ใช่การซื้อ)',
   'achievement_badge', 'legendary', false, 'supporter', 'public', 'approved', 'ended', 'equippable',
   jsonb_build_object('supporter_rank', 'platinum'), now(), now())
on conflict (slug) do nothing;

-- READ-ONLY mapping: financial signals -> highest supporter milestone rank.
-- Reads reader_topup_cycle, reader_rank_defs, reader_cosmetic_rank(), profiles.comment_frame / profile_frame.
-- profile_frame is admin-assigned decoration (see 0082): reported for drift diagnostics but NOT used for eligibility.
create or replace function public.collection_supporter_candidates(
  p_user uuid default null,
  p_after uuid default null,
  p_limit integer default null
)
returns table (
  cand_user_id uuid,
  lifetime_topup numeric,
  cycles_completed integer,
  computed_rank text,
  comment_frame text,
  profile_frame text,
  milestone_rank text,
  milestone_order integer
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    p.id,
    coalesce(c.lifetime_topup, 0),
    coalesce(c.cycles_completed, 0),
    rk.computed,
    p.comment_frame,
    p.profile_frame,
    best.id,
    best.sort_order
  from public.profiles p
  left join public.reader_topup_cycle c on c.user_id = p.id
  cross join lateral (
    select public.reader_cosmetic_rank(coalesce(c.lifetime_topup, 0), coalesce(c.cycles_completed, 0)) as computed
  ) rk
  join lateral (
    select d.id, d.sort_order
    from public.reader_rank_defs d
    where d.sort_order > 0
      and d.id in (rk.computed, nullif(p.comment_frame, 'none'))
    order by d.sort_order desc
    limit 1
  ) best on true
  where (p_user is null or p.id = p_user)
    and (p_after is null or p.id > p_after)
    and p.status = 'active'
  order by p.id
  limit coalesce(p_limit, 2147483647);
$$;

revoke all on function public.collection_supporter_candidates(uuid, uuid, integer)
  from public, anon, authenticated, service_role;

-- Grants every milestone <= user's highest milestone. Idempotent via stable keys.
create or replace function public.collection_supporter_grant_for_user(
  p_user uuid,
  p_actor uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  c record;
  rk record;
  v_item uuid;
  v_g jsonb;
  v_granted integer := 0;
  v_replayed integer := 0;
  v_failed integer := 0;
begin
  select * into c from public.collection_supporter_candidates(p_user, null, 1) limit 1;
  if not found then
    return jsonb_build_object('granted', 0, 'replayed', 0, 'failed', 0, 'milestone_rank', null);
  end if;

  for rk in
    select d.id, d.sort_order
    from public.reader_rank_defs d
    where d.sort_order > 0 and d.sort_order <= c.milestone_order
    order by d.sort_order
  loop
    begin
      v_item := public.collection_stable_uuid('supporter-milestone-' || rk.id);
      perform 1 from public.collection_items where id = v_item;
      if not found then
        v_failed := v_failed + 1;
        continue;
      end if;
      v_g := public.collection_internal_grant_item(
        p_user, v_item, 'supporter_migrate', 'supporter_milestone:' || rk.id,
        'supporter cosmetic milestone (read-only financial signal)',
        public.collection_stable_uuid('supporter-milestone:' || p_user::text || ':' || v_item::text),
        p_actor,
        jsonb_build_object('rank', rk.id, 'lifetime_topup', c.lifetime_topup, 'cycles_completed', c.cycles_completed)
      );
      if coalesce((v_g->>'replayed')::boolean, false) then
        v_replayed := v_replayed + 1;
      else
        v_granted := v_granted + 1;
      end if;
    exception when others then
      v_failed := v_failed + 1;
    end;
  end loop;

  return jsonb_build_object(
    'granted', v_granted,
    'replayed', v_replayed,
    'failed', v_failed,
    'milestone_rank', c.milestone_rank
  );
end;
$$;

revoke all on function public.collection_supporter_grant_for_user(uuid, uuid)
  from public, anon, authenticated, service_role;

create or replace function public.admin_migrate_supporter_cosmetics_preview(p_sample integer default 25)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  s public.collection_settings%rowtype;
  v_summary jsonb;
  v_sample jsonb;
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN';
  end if;
  select * into s from public.collection_settings where singleton = true;

  with cand as (
    select * from public.collection_supporter_candidates(null, null, null)
  ),
  expected as (
    select
      c.cand_user_id,
      d.id as rank_id,
      public.collection_stable_uuid('supporter-milestone-' || d.id) as item_id
    from cand c
    join public.reader_rank_defs d on d.sort_order > 0 and d.sort_order <= c.milestone_order
  ),
  checked as (
    select
      x.*,
      exists (
        select 1 from public.collection_grant_events g
        where g.idempotency_key = public.collection_stable_uuid(
          'supporter-milestone:' || x.cand_user_id::text || ':' || x.item_id::text)
      ) as already_granted,
      exists (select 1 from public.collection_items i where i.id = x.item_id) as item_exists
    from expected x
  )
  select jsonb_build_object(
    'candidate_users', (select count(*) from cand),
    'expected_grants', (select count(*) from checked),
    'already_granted', (select count(*) from checked where already_granted),
    'would_grant', (select count(*) from checked where not already_granted and item_exists),
    'missing_items', (select count(*) from checked where not item_exists),
    'by_rank', coalesce((
      select jsonb_object_agg(r.milestone_rank, r.n)
      from (select milestone_rank, count(*) as n from cand group by milestone_rank) r
    ), '{}'::jsonb),
    'drift_computed_vs_comment_frame', (
      select count(*) from cand where comment_frame is distinct from computed_rank
    ),
    'admin_frame_differs', (
      select count(*) from cand
      where coalesce(profile_frame, 'none') <> coalesce(comment_frame, 'none')
    )
  ) into v_summary;

  select coalesce(jsonb_agg(to_jsonb(z)), '[]'::jsonb) into v_sample
  from (
    select cand_user_id as user_id, lifetime_topup, cycles_completed, computed_rank,
           comment_frame, profile_frame, milestone_rank
    from public.collection_supporter_candidates(null, null, greatest(1, least(coalesce(p_sample, 25), 200)))
  ) z;

  return jsonb_build_object(
    'read_only', true,
    'bridge_enabled', coalesce(s.supporter_cosmetics_bridge_enabled, false),
    'summary', v_summary,
    'sample', v_sample
  );
end;
$$;

revoke all on function public.admin_migrate_supporter_cosmetics_preview(integer)
  from public, anon, authenticated, service_role;
grant execute on function public.admin_migrate_supporter_cosmetics_preview(integer) to authenticated;

-- Batched apply (cursor on user id). Writes ONLY collection_* + audit_log.
create or replace function public.admin_migrate_supporter_cosmetics_apply(
  p_batch_size integer default 500,
  p_after_user uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.collection_settings%rowtype;
  v_batch integer := greatest(1, least(coalesce(p_batch_size, 500), 2000));
  c record;
  v_res jsonb;
  v_users integer := 0;
  v_granted integer := 0;
  v_replayed integer := 0;
  v_failed integer := 0;
  v_last uuid := null;
  v_out jsonb;
begin
  if not public.is_admin('superadmin') then
    raise exception 'FORBIDDEN';
  end if;
  select * into s from public.collection_settings where singleton = true;
  if not found or not coalesce(s.supporter_cosmetics_bridge_enabled, false) then
    raise exception 'SUPPORTER_BRIDGE_DISABLED';
  end if;

  for c in
    select cand_user_id from public.collection_supporter_candidates(null, p_after_user, v_batch)
  loop
    v_users := v_users + 1;
    v_last := c.cand_user_id;
    begin
      v_res := public.collection_supporter_grant_for_user(c.cand_user_id, auth.uid());
      v_granted := v_granted + coalesce((v_res->>'granted')::integer, 0);
      v_replayed := v_replayed + coalesce((v_res->>'replayed')::integer, 0);
      v_failed := v_failed + coalesce((v_res->>'failed')::integer, 0);
    exception when others then
      v_failed := v_failed + 1;
    end;
  end loop;

  v_out := jsonb_build_object(
    'processed_users', v_users,
    'granted', v_granted,
    'replayed', v_replayed,
    'failed', v_failed,
    'next_after_user', v_last,
    'done', v_users < v_batch
  );

  insert into public.audit_log(actor_id, action, target_table, target_id, after_data)
  values (auth.uid(), 'ADMIN_MIGRATE_SUPPORTER_COSMETICS', 'collection_ownership', coalesce(p_after_user::text, 'start'), v_out);

  return v_out;
end;
$$;

revoke all on function public.admin_migrate_supporter_cosmetics_apply(integer, uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.admin_migrate_supporter_cosmetics_apply(integer, uuid) to authenticated;

-- Self-service lazy sync: NEVER raises (safe to call beside wallet / top-up UI).
create or replace function public.collection_sync_my_supporter_cosmetics()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  s public.collection_settings%rowtype;
begin
  if uid is null then
    return jsonb_build_object('ok', false, 'reason', 'UNAUTHORIZED');
  end if;
  begin
    select * into s from public.collection_settings where singleton = true;
    if not found or not coalesce(s.collection_enabled, false)
       or not coalesce(s.supporter_cosmetics_bridge_enabled, false) then
      return jsonb_build_object('ok', false, 'reason', 'DISABLED');
    end if;
    return jsonb_build_object('ok', true) || public.collection_supporter_grant_for_user(uid, null);
  exception when others then
    return jsonb_build_object('ok', false, 'reason', 'COLLECTION_ERROR');
  end;
end;
$$;

revoke all on function public.collection_sync_my_supporter_cosmetics()
  from public, anon, authenticated, service_role;
grant execute on function public.collection_sync_my_supporter_cosmetics() to authenticated;

-- ── Flags: client + admin settings (copy of 0092 + 2 flags) ─────────────────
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
      'creator_stats_enabled', false,
      'creator_rewards_enabled', false,
      'events_enabled', false,
      'supporter_cosmetics_bridge_enabled', false
    );
  end if;
  return jsonb_build_object(
    'collection_enabled', s.collection_enabled,
    'profile_collection_picker_enabled', s.profile_collection_picker_enabled,
    'qualified_reads_enabled', s.qualified_reads_enabled,
    'achievements_enabled', coalesce(s.achievements_enabled, true),
    'achievements_auto_grant', coalesce(s.achievements_auto_grant, false),
    'reader_stats_enabled', coalesce(s.reader_stats_enabled, true),
    'creator_stats_enabled', coalesce(s.creator_stats_enabled, true),
    'creator_rewards_enabled', coalesce(s.creator_rewards_enabled, false),
    'events_enabled', coalesce(s.events_enabled, false),
    'supporter_cosmetics_bridge_enabled', coalesce(s.supporter_cosmetics_bridge_enabled, false)
  );
end;
$$;

create or replace function public.admin_update_collection_settings(p_patch jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.collection_settings%rowtype;
begin
  if not public.is_admin('superadmin') then raise exception 'FORBIDDEN'; end if;
  select * into strict s from public.collection_settings where singleton = true for update;
  update public.collection_settings
  set collection_enabled = coalesce((p_patch->>'collection_enabled')::boolean, collection_enabled),
      profile_collection_picker_enabled = coalesce((p_patch->>'profile_collection_picker_enabled')::boolean, profile_collection_picker_enabled),
      qualified_reads_enabled = coalesce((p_patch->>'qualified_reads_enabled')::boolean, qualified_reads_enabled),
      achievements_enabled = coalesce((p_patch->>'achievements_enabled')::boolean, achievements_enabled),
      achievements_auto_grant = coalesce((p_patch->>'achievements_auto_grant')::boolean, achievements_auto_grant),
      reader_stats_enabled = coalesce((p_patch->>'reader_stats_enabled')::boolean, reader_stats_enabled),
      creator_stats_enabled = coalesce((p_patch->>'creator_stats_enabled')::boolean, creator_stats_enabled),
      creator_rewards_enabled = coalesce((p_patch->>'creator_rewards_enabled')::boolean, creator_rewards_enabled),
      events_enabled = coalesce((p_patch->>'events_enabled')::boolean, events_enabled),
      supporter_cosmetics_bridge_enabled = coalesce((p_patch->>'supporter_cosmetics_bridge_enabled')::boolean, supporter_cosmetics_bridge_enabled),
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

notify pgrst, 'reload schema';

commit;
