begin;

-- Twilight Collection Phase 5: Reader/Creator Identity Cards + Monthly/Yearly Wrapped.
-- ADDITIVE ONLY (after 0094). Does not edit applied migrations; only re-declares
-- collection_client_flags / admin_update_collection_settings (create or replace, same
-- pattern as 0089/0092/0094) to expose the two new feature flags.
--
-- Product guardrails (enforced by design):
--   * PRIVATE BY DEFAULT: every card starts 'private' with no share token. Publishing is an
--     explicit owner action. Wallet / top-up / spend data is never part of a card, label or
--     reader wrapped. Creator financial figures live ONLY in the private creator summary /
--     creator_period_snapshots.financial_payload and are never rendered on a public card.
--   * Sensitive reader fields (stats / achievements / category affinity) need BOTH the card's
--     field toggle AND the matching reader_privacy_settings flag. Filtering runs on every render.
--   * Identity labels are DESCRIPTIVE only (e.g. "Fantasy Wanderer"). They are not a level,
--     rank, permission, XP, mission or leaderboard and unlock nothing.
--   * Cosmetics on cards reuse collection_ownership / collection_equipment; ownership is
--     re-verified at render time, so a revoked item silently disappears from the card.
--   * All period cut-offs use Asia/Bangkok calendar months/years. Numbers come only from
--     reader_qualified_reads / reader_qualified_read_periods / achievement_grants /
--     collection_grant_events / author tables; nothing is estimated or fabricated.
--   * Frozen snapshots are immutable (trigger) so historical wrapped is stable.

-- ── Feature flags (default OFF) ─────────────────────────────────────────────
alter table public.collection_settings
  add column if not exists identity_cards_enabled boolean not null default false,
  add column if not exists reading_wrapped_enabled boolean not null default false;

-- ── Pure helpers ────────────────────────────────────────────────────────────
create or replace function public.collection_identity_allowed_fields(p_audience text)
returns text[]
language sql
immutable
set search_path = ''
as $$
  select case lower(coalesce(p_audience, ''))
    when 'reader' then array['display_name', 'avatar', 'identity_label', 'cosmetics', 'member_since', 'stats', 'top_categories', 'achievements']
    when 'creator' then array['display_name', 'avatar', 'bio', 'cosmetics', 'member_since', 'stats', 'top_categories', 'achievements']
    else '{}'::text[]
  end;
$$;

create or replace function public.collection_identity_allowed_stats(p_audience text)
returns text[]
language sql
immutable
set search_path = ''
as $$
  select case lower(coalesce(p_audience, ''))
    when 'reader' then array['unique_chapters', 'unique_works', 'completed_works', 'creators_read']
    when 'creator' then array['published_works', 'published_chapters', 'completed_works', 'followers', 'unique_readers']
    else '{}'::text[]
  end;
$$;

create or replace function public.collection_identity_allowed_card_kinds(p_audience text)
returns text[]
language sql
immutable
set search_path = ''
as $$
  select case lower(coalesce(p_audience, ''))
    when 'reader' then array['default', 'fantasy', 'romance', 'action', 'seasonal', 'special']
    when 'creator' then array['default', 'creator', 'seasonal', 'special']
    else '{}'::text[]
  end;
$$;

create or replace function public.collection_identity_normalize_kind(p_kind text)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  k text := lower(trim(coalesce(p_kind, 'reader')));
begin
  if k not in ('reader', 'creator') then
    raise exception 'INVALID_KIND';
  end if;
  return k;
end;
$$;

create or replace function public.collection_wrapped_new_token()
returns text
language sql
volatile
set search_path = ''
as $$
  -- 2 x v4 uuid (CSPRNG) => 64 hex chars, ~244 bits of entropy.
  select replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
$$;

create or replace function public.collection_wrapped_patch_object(p_patch jsonb, p_key text, p_current jsonb)
returns jsonb
language plpgsql
immutable
set search_path = ''
as $$
begin
  if p_patch ? p_key then
    if jsonb_typeof(p_patch -> p_key) <> 'object' then
      raise exception 'INVALID_%', upper(p_key);
    end if;
    return p_patch -> p_key;
  end if;
  return p_current;
end;
$$;

create or replace function public.collection_wrapped_text_array(p_json jsonb)
returns text[]
language plpgsql
immutable
set search_path = ''
as $$
begin
  if p_json is null or jsonb_typeof(p_json) <> 'array' then
    raise exception 'INVALID_ARRAY';
  end if;
  return coalesce(array(
    select distinct lower(trim(e))
    from jsonb_array_elements_text(p_json) e
    where nullif(trim(e), '') is not null
    order by 1
  ), '{}'::text[]);
end;
$$;

-- Asia/Bangkok period bounds. Month key 'YYYY-MM', year key 'YYYY'. [start_ts, end_ts) half-open.
create or replace function public.collection_wrapped_period_bounds(p_kind text, p_key text)
returns table (
  start_ts timestamptz,
  end_ts timestamptz,
  start_year integer,
  start_month integer,
  end_year integer,
  end_month integer,
  is_closed boolean
)
language plpgsql
stable
set search_path = ''
as $$
declare
  k text := lower(trim(coalesce(p_kind, '')));
  key text := coalesce(p_key, '');
  y integer;
  m integer;
  sl timestamp;
  el timestamp;
begin
  if k = 'month' then
    if key !~ '^[0-9]{4}-(0[1-9]|1[0-2])$' then
      raise exception 'INVALID_PERIOD';
    end if;
    y := substr(key, 1, 4)::integer;
    m := substr(key, 6, 2)::integer;
    sl := make_timestamp(y, m, 1, 0, 0, 0);
    el := sl + interval '1 month';
  elsif k = 'year' then
    if key !~ '^[0-9]{4}$' then
      raise exception 'INVALID_PERIOD';
    end if;
    y := key::integer;
    m := 1;
    sl := make_timestamp(y, 1, 1, 0, 0, 0);
    el := make_timestamp(y + 1, 1, 1, 0, 0, 0);
  else
    raise exception 'INVALID_PERIOD_KIND';
  end if;

  if y < 2000 or y > 9000 then
    raise exception 'INVALID_PERIOD';
  end if;

  return query
  select
    (sl at time zone 'Asia/Bangkok'),
    (el at time zone 'Asia/Bangkok'),
    y,
    m,
    extract(year from (el - interval '1 second'))::integer,
    extract(month from (el - interval '1 second'))::integer,
    ((el at time zone 'Asia/Bangkok') <= now());
end;
$$;

-- ── Tables ──────────────────────────────────────────────────────────────────
create table if not exists public.wrapped_settings (
  singleton boolean primary key default true check (singleton),
  min_chapters_for_label integer not null default 5 check (min_chapters_for_label between 1 and 1000),
  min_chapters_for_wrapped integer not null default 1 check (min_chapters_for_wrapped between 1 and 1000),
  label_window_months integer not null default 3 check (label_window_months between 1 and 12),
  default_label_name text not null default 'Curious Reader' check (length(trim(default_label_name)) between 1 and 80),
  share_links_enabled boolean not null default true,
  updated_at timestamptz not null default now()
);

insert into public.wrapped_settings (singleton) values (true) on conflict (singleton) do nothing;

create table if not exists public.identity_templates (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9][a-z0-9-]{1,79}$'),
  name text not null check (length(trim(name)) between 1 and 120),
  audience text not null check (audience in ('reader', 'creator')),
  layout jsonb not null default '{}'::jsonb check (jsonb_typeof(layout) = 'object'),
  typography jsonb not null default '{}'::jsonb check (jsonb_typeof(typography) = 'object'),
  color_theme jsonb not null default '{}'::jsonb check (jsonb_typeof(color_theme) = 'object'),
  supported_fields text[] not null default '{}'
    check (supported_fields <@ (public.collection_identity_allowed_fields('reader') || public.collection_identity_allowed_fields('creator'))),
  branding jsonb not null default '{}'::jsonb check (jsonb_typeof(branding) = 'object'),
  active boolean not null default true,
  created_by uuid references public.profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists identity_templates_audience_idx
  on public.identity_templates (audience, active);

-- Admin-managed descriptive labels. NOT a level / rank / permission.
create table if not exists public.identity_rules (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9][a-z0-9-]{1,79}$'),
  display_name text not null check (length(trim(display_name)) between 1 and 80),
  description text not null default '' check (length(description) <= 500),
  match_kind text not null default 'category' check (match_kind in ('category', 'content_type', 'work_origin')),
  -- category_slug is matched by slug at runtime (no FK: removing a category must not break labels).
  category_slug text check (category_slug is null or category_slug ~ '^[a-z0-9][a-z0-9-]{0,159}$'),
  match_value text,
  min_affinity numeric(5,2) not null default 30 check (min_affinity > 0 and min_affinity <= 100),
  priority integer not null default 100 check (priority between 0 and 10000),
  active boolean not null default true,
  created_by uuid references public.profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (
    match_kind = 'category'
    or (match_kind = 'content_type' and match_value in ('novel', 'manga'))
    or (match_kind = 'work_origin' and match_value in ('original', 'translation'))
  )
);

create index if not exists identity_rules_active_idx
  on public.identity_rules (active, priority);

create table if not exists public.card_templates (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9][a-z0-9-]{1,79}$'),
  name text not null check (length(trim(name)) between 1 and 120),
  kind text not null default 'default'
    check (kind in ('default', 'fantasy', 'romance', 'action', 'seasonal', 'creator', 'special')),
  background_object_path text check (background_object_path is null or background_object_path !~ '(^/|\.\.)'),
  layout jsonb not null default '{}'::jsonb check (jsonb_typeof(layout) = 'object'),
  typography jsonb not null default '{}'::jsonb check (jsonb_typeof(typography) = 'object'),
  color_theme jsonb not null default '{}'::jsonb check (jsonb_typeof(color_theme) = 'object'),
  supported_fields text[] not null default '{}'
    check (supported_fields <@ (public.collection_identity_allowed_fields('reader') || public.collection_identity_allowed_fields('creator'))),
  branding jsonb not null default '{}'::jsonb check (jsonb_typeof(branding) = 'object'),
  active boolean not null default true,
  created_by uuid references public.profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists card_templates_kind_idx
  on public.card_templates (kind, active);

create table if not exists public.user_identity_cards (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references public.profiles(id) on delete cascade,
  template_id uuid references public.identity_templates(id) on delete set null,
  card_template_id uuid references public.card_templates(id) on delete set null,
  visibility text not null default 'private' check (visibility in ('private', 'unlisted', 'public')),
  share_token text unique check (share_token is null or share_token ~ '^[a-f0-9]{64}$'),
  published_at timestamptz,
  field_visibility jsonb not null default '{}'::jsonb check (jsonb_typeof(field_visibility) = 'object'),
  stats_toggles jsonb not null default '{}'::jsonb check (jsonb_typeof(stats_toggles) = 'object'),
  featured_achievement_ids uuid[] not null default '{}' check (cardinality(featured_achievement_ids) <= 6),
  frame_item_id uuid references public.collection_items(id) on delete set null,
  background_item_id uuid references public.collection_items(id) on delete set null,
  badge_item_id uuid references public.collection_items(id) on delete set null,
  title_item_id uuid references public.collection_items(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (
    (visibility = 'private' and share_token is null and published_at is null)
    or (visibility <> 'private' and share_token is not null and published_at is not null)
  )
);

create table if not exists public.creator_identity_cards (
  id uuid primary key default gen_random_uuid(),
  author_id uuid not null unique references public.authors(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  template_id uuid references public.identity_templates(id) on delete set null,
  card_template_id uuid references public.card_templates(id) on delete set null,
  visibility text not null default 'private' check (visibility in ('private', 'unlisted', 'public')),
  share_token text unique check (share_token is null or share_token ~ '^[a-f0-9]{64}$'),
  published_at timestamptz,
  field_visibility jsonb not null default '{}'::jsonb check (jsonb_typeof(field_visibility) = 'object'),
  stats_toggles jsonb not null default '{}'::jsonb check (jsonb_typeof(stats_toggles) = 'object'),
  featured_achievement_ids uuid[] not null default '{}' check (cardinality(featured_achievement_ids) <= 6),
  frame_item_id uuid references public.collection_items(id) on delete set null,
  background_item_id uuid references public.collection_items(id) on delete set null,
  badge_item_id uuid references public.collection_items(id) on delete set null,
  title_item_id uuid references public.collection_items(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (
    (visibility = 'private' and share_token is null and published_at is null)
    or (visibility <> 'private' and share_token is not null and published_at is not null)
  )
);

create index if not exists creator_identity_cards_user_idx
  on public.creator_identity_cards (user_id);

-- Token registry. Owner revokes / regenerates; revoked rows are kept for audit.
create table if not exists public.public_share_links (
  id uuid primary key default gen_random_uuid(),
  token text not null unique check (token ~ '^[a-f0-9]{64}$'),
  subject_kind text not null check (subject_kind in ('reader_identity_card', 'creator_identity_card')),
  subject_id uuid not null,
  owner_user_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  revoked_at timestamptz,
  revoked_reason text check (revoked_reason is null or length(revoked_reason) <= 200)
);

create unique index if not exists public_share_links_active_uniq
  on public.public_share_links (subject_kind, subject_id)
  where revoked_at is null;

create index if not exists public_share_links_owner_idx
  on public.public_share_links (owner_user_id, created_at desc);

-- Frozen aggregates (stable history).
create table if not exists public.reading_period_snapshots (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  period_kind text not null check (period_kind in ('month', 'year')),
  period_key text not null,
  payload jsonb not null check (jsonb_typeof(payload) = 'object'),
  schema_version integer not null default 1 check (schema_version between 1 and 999),
  created_at timestamptz not null default now(),
  unique (user_id, period_kind, period_key),
  check (
    (period_kind = 'month' and period_key ~ '^[0-9]{4}-(0[1-9]|1[0-2])$')
    or (period_kind = 'year' and period_key ~ '^[0-9]{4}$')
  )
);

create index if not exists reading_period_snapshots_user_idx
  on public.reading_period_snapshots (user_id, period_kind, period_key desc);

create table if not exists public.creator_period_snapshots (
  id uuid primary key default gen_random_uuid(),
  author_id uuid not null references public.authors(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  period_kind text not null check (period_kind in ('month', 'year')),
  period_key text not null,
  -- payload: never contains financial data. financial_payload: owner / finance admin only.
  payload jsonb not null check (jsonb_typeof(payload) = 'object'),
  financial_payload jsonb check (financial_payload is null or jsonb_typeof(financial_payload) = 'object'),
  schema_version integer not null default 1 check (schema_version between 1 and 999),
  created_at timestamptz not null default now(),
  unique (author_id, period_kind, period_key),
  check (
    (period_kind = 'month' and period_key ~ '^[0-9]{4}-(0[1-9]|1[0-2])$')
    or (period_kind = 'year' and period_key ~ '^[0-9]{4}$')
  )
);

create index if not exists creator_period_snapshots_user_idx
  on public.creator_period_snapshots (user_id, period_kind, period_key desc);

create or replace function public.collection_wrapped_snapshot_immutable()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'SNAPSHOT_IMMUTABLE';
end;
$$;

drop trigger if exists reading_period_snapshots_immutable on public.reading_period_snapshots;
create trigger reading_period_snapshots_immutable
  before update on public.reading_period_snapshots
  for each row execute function public.collection_wrapped_snapshot_immutable();

drop trigger if exists creator_period_snapshots_immutable on public.creator_period_snapshots;
create trigger creator_period_snapshots_immutable
  before update on public.creator_period_snapshots
  for each row execute function public.collection_wrapped_snapshot_immutable();

-- ── Feature gate helpers (definer so RLS policies need not read admin-only settings) ──
create or replace function public.collection_identity_enabled()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select s.identity_cards_enabled and s.collection_enabled
    from public.collection_settings s
    where s.singleton = true
  ), false);
$$;

create or replace function public.collection_wrapped_enabled()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select s.reading_wrapped_enabled and s.collection_enabled
    from public.collection_settings s
    where s.singleton = true
  ), false);
$$;

revoke all on function public.collection_identity_enabled() from public, anon, authenticated, service_role;
revoke all on function public.collection_wrapped_enabled() from public, anon, authenticated, service_role;
grant execute on function public.collection_identity_enabled() to anon, authenticated;
grant execute on function public.collection_wrapped_enabled() to anon, authenticated;

-- ── RLS (strict) + table privileges ─────────────────────────────────────────
alter table public.wrapped_settings enable row level security;
alter table public.identity_templates enable row level security;
alter table public.identity_rules enable row level security;
alter table public.card_templates enable row level security;
alter table public.user_identity_cards enable row level security;
alter table public.creator_identity_cards enable row level security;
alter table public.public_share_links enable row level security;
alter table public.reading_period_snapshots enable row level security;
alter table public.creator_period_snapshots enable row level security;

drop policy if exists wrapped_settings_admin_read on public.wrapped_settings;
create policy wrapped_settings_admin_read on public.wrapped_settings
  for select to authenticated
  using (public.is_admin());

drop policy if exists identity_templates_read on public.identity_templates;
create policy identity_templates_read on public.identity_templates
  for select
  using (public.is_admin() or (active = true and public.collection_identity_enabled()));

drop policy if exists identity_rules_read on public.identity_rules;
create policy identity_rules_read on public.identity_rules
  for select
  using (public.is_admin() or (active = true and public.collection_identity_enabled()));

drop policy if exists card_templates_read on public.card_templates;
create policy card_templates_read on public.card_templates
  for select
  using (public.is_admin() or (active = true and public.collection_identity_enabled()));

-- Cards / share links: owner-only policies, and NO direct table grants (RPC only) so the
-- share token can never be read by admins or other users through PostgREST.
drop policy if exists user_identity_cards_owner on public.user_identity_cards;
create policy user_identity_cards_owner on public.user_identity_cards
  for select to authenticated
  using (user_id = auth.uid());

drop policy if exists creator_identity_cards_owner on public.creator_identity_cards;
create policy creator_identity_cards_owner on public.creator_identity_cards
  for select to authenticated
  using (user_id = auth.uid());

drop policy if exists public_share_links_owner on public.public_share_links;
create policy public_share_links_owner on public.public_share_links
  for select to authenticated
  using (owner_user_id = auth.uid());

drop policy if exists reading_period_snapshots_owner on public.reading_period_snapshots;
create policy reading_period_snapshots_owner on public.reading_period_snapshots
  for select to authenticated
  using (user_id = auth.uid() or public.is_admin('superadmin'));

drop policy if exists creator_period_snapshots_owner on public.creator_period_snapshots;
create policy creator_period_snapshots_owner on public.creator_period_snapshots
  for select to authenticated
  using (user_id = auth.uid() or public.is_admin('finance'));

revoke all on public.wrapped_settings from public, anon, authenticated;
revoke all on public.identity_templates from public, anon, authenticated;
revoke all on public.identity_rules from public, anon, authenticated;
revoke all on public.card_templates from public, anon, authenticated;
revoke all on public.user_identity_cards from public, anon, authenticated;
revoke all on public.creator_identity_cards from public, anon, authenticated;
revoke all on public.public_share_links from public, anon, authenticated;
revoke all on public.reading_period_snapshots from public, anon, authenticated;
revoke all on public.creator_period_snapshots from public, anon, authenticated;

grant select on public.identity_templates to anon, authenticated;
grant select on public.identity_rules to anon, authenticated;
grant select on public.card_templates to anon, authenticated;
grant select on public.reading_period_snapshots to authenticated;
grant select on public.creator_period_snapshots to authenticated;

-- ── Seed (idempotent) ───────────────────────────────────────────────────────
insert into public.identity_templates (slug, name, audience, layout, typography, color_theme, supported_fields, branding)
values
  (
    'default-reader', 'Twilight Reader', 'reader',
    '{"variant":"portrait","sections":["header","label","stats","achievements"]}'::jsonb,
    '{"font_family":"inherit","title_weight":700}'::jsonb,
    '{"mode":"auto","accent":"#7c6cff"}'::jsonb,
    public.collection_identity_allowed_fields('reader'),
    '{"show_logo":true,"watermark":"Twilight Collection"}'::jsonb
  ),
  (
    'default-creator', 'Twilight Creator', 'creator',
    '{"variant":"portrait","sections":["header","bio","stats","achievements"]}'::jsonb,
    '{"font_family":"inherit","title_weight":700}'::jsonb,
    '{"mode":"auto","accent":"#7c6cff"}'::jsonb,
    public.collection_identity_allowed_fields('creator'),
    '{"show_logo":true,"watermark":"Twilight Collection"}'::jsonb
  )
on conflict (slug) do nothing;

insert into public.card_templates (slug, name, kind, background_object_path, layout, typography, color_theme, supported_fields, branding)
values (
  'twilight-default', 'Twilight Default', 'default', null,
  '{"aspect_ratio":"4:5","padding":24}'::jsonb,
  '{"font_family":"inherit","title_weight":700}'::jsonb,
  '{"mode":"auto","accent":"#7c6cff"}'::jsonb,
  (public.collection_identity_allowed_fields('reader') || public.collection_identity_allowed_fields('creator')),
  '{"show_logo":true,"watermark":"Twilight Collection"}'::jsonb
)
on conflict (slug) do nothing;

insert into public.identity_rules (slug, display_name, description, match_kind, category_slug, match_value, min_affinity, priority)
values
  ('fantasy-wanderer', 'Fantasy Wanderer', 'Reads a lot of fantasy.', 'category', 'fantasy', null, 30, 10),
  ('romance-dreamer', 'Romance Dreamer', 'Reads a lot of romance.', 'category', 'romance', null, 30, 10),
  ('mystery-seeker', 'Mystery Seeker', 'Reads a lot of mystery.', 'category', 'mystery', null, 30, 10),
  ('action-explorer', 'Action Explorer', 'Reads a lot of action.', 'category', 'action', null, 30, 10),
  ('canvas-enthusiast', 'Canvas Enthusiast', 'Mostly reads original Canvas works.', 'work_origin', null, 'original', 60, 20),
  ('novel-adventurer', 'Novel Adventurer', 'Mostly reads novels.', 'content_type', null, 'novel', 60, 30)
on conflict (slug) do nothing;

-- ── Aggregation helpers (internal; no auth, never granted) ──────────────────
create or replace function public.collection_wrapped_reader_src(
  p_user uuid,
  p_sy integer,
  p_sm integer,
  p_ey integer,
  p_em integer
)
returns table (
  chapter_id uuid,
  work_id uuid,
  author_id uuid,
  py integer,
  pm integer,
  content_type text,
  work_origin text,
  category_slugs text[],
  read_count integer,
  first_qualified_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  select p.chapter_id, p.work_id, p.author_id, p.year, p.month, p.content_type::text, p.work_origin,
         p.category_slugs, p.read_count, p.first_qualified_at
  from public.reader_qualified_read_periods p
  join public.reader_qualified_reads r
    on r.user_id = p.user_id
   and r.chapter_id = p.chapter_id
   and r.qualification_status = 'qualified'
  where p.user_id = p_user
    and (p.year * 100 + p.month) between (p_sy * 100 + p_sm) and (p_ey * 100 + p_em);
$$;

create or replace function public.collection_wrapped_author_src(
  p_author uuid,
  p_sy integer,
  p_sm integer,
  p_ey integer,
  p_em integer
)
returns table (
  reader_id uuid,
  chapter_id uuid,
  work_id uuid,
  py integer,
  pm integer,
  category_slugs text[],
  read_count integer
)
language sql
stable
security definer
set search_path = ''
as $$
  select p.user_id, p.chapter_id, p.work_id, p.year, p.month, p.category_slugs, p.read_count
  from public.reader_qualified_read_periods p
  join public.reader_qualified_reads r
    on r.user_id = p.user_id
   and r.chapter_id = p.chapter_id
   and r.qualification_status = 'qualified'
  where p.author_id = p_author
    and (p.year * 100 + p.month) between (p_sy * 100 + p_sm) and (p_ey * 100 + p_em);
$$;

-- Weighted 1/N affinity per category over a window (same weighting as monthly affinity).
create or replace function public.collection_wrapped_category_weights(
  p_user uuid,
  p_sy integer,
  p_sm integer,
  p_ey integer,
  p_em integer
)
returns table (category_slug text, weight numeric, percent numeric)
language sql
stable
security definer
set search_path = ''
as $$
  with w as (
    select trim(slug) as slug,
           sum(1.0 / greatest(cardinality(s.category_slugs), 1))::numeric as wt
    from public.collection_wrapped_reader_src(p_user, p_sy, p_sm, p_ey, p_em) s
    cross join lateral unnest(s.category_slugs) as slug
    where nullif(trim(slug), '') is not null
    group by trim(slug)
  )
  select w.slug, w.wt, round(100.0 * w.wt / nullif(sum(w.wt) over (), 0), 4)
  from w
  order by 3 desc, 1;
$$;

-- Window: no year => trailing N Bangkok months (incl. current); year only => whole year; year+month => month.
create or replace function public.collection_wrapped_window(p_year integer default null, p_month integer default null)
returns table (sy integer, sm integer, ey integer, em integer)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  parts record;
  ws public.wrapped_settings%rowtype;
  v_start timestamp;
begin
  if p_month is not null and p_year is null then
    raise exception 'INVALID_PERIOD';
  end if;
  if p_year is not null and (p_year < 2000 or p_year > 9000) then
    raise exception 'INVALID_PERIOD';
  end if;
  if p_month is not null and (p_month < 1 or p_month > 12) then
    raise exception 'INVALID_PERIOD';
  end if;

  if p_year is not null and p_month is not null then
    return query select p_year, p_month, p_year, p_month;
  elsif p_year is not null then
    return query select p_year, 1, p_year, 12;
  else
    select * into parts from public.collection_bangkok_parts(now());
    select * into ws from public.wrapped_settings where singleton = true;
    v_start := make_date(parts.y, parts.m, 1) - ((coalesce(ws.label_window_months, 3) - 1) * interval '1 month');
    return query select
      extract(year from v_start)::integer,
      extract(month from v_start)::integer,
      parts.y,
      parts.m;
  end if;
end;
$$;

-- ── Identity label (descriptive, from affinity + admin rules) ───────────────
create or replace function public.collection_identity_label_core(
  p_user uuid,
  p_sy integer,
  p_sm integer,
  p_ey integer,
  p_em integer
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  ws public.wrapped_settings%rowtype;
  v_total integer;
  v_min integer;
  v_default text;
  r record;
begin
  select * into ws from public.wrapped_settings where singleton = true;
  v_min := coalesce(ws.min_chapters_for_label, 5);
  v_default := coalesce(ws.default_label_name, 'Curious Reader');

  select count(distinct s.chapter_id)::integer into v_total
  from public.collection_wrapped_reader_src(p_user, p_sy, p_sm, p_ey, p_em) s;

  if v_total < v_min then
    return jsonb_build_object(
      'slug', null,
      'display_name', v_default,
      'source', 'default',
      'sufficient_data', false,
      'total_chapters', v_total,
      'affinity_percent', null,
      'match_kind', null
    );
  end if;

  select c.slug, c.display_name, c.match_kind, c.pct into r
  from (
    select
      ir.slug, ir.display_name, ir.match_kind, ir.min_affinity, ir.priority,
      case ir.match_kind
        when 'category' then coalesce((
          select w.percent
          from public.collection_wrapped_category_weights(p_user, p_sy, p_sm, p_ey, p_em) w
          where w.category_slug = ir.category_slug
        ), 0)
        when 'content_type' then 100.0 * (
          select count(distinct s.chapter_id)
          from public.collection_wrapped_reader_src(p_user, p_sy, p_sm, p_ey, p_em) s
          where s.content_type = ir.match_value
        ) / v_total
        else 100.0 * (
          select count(distinct s.chapter_id)
          from public.collection_wrapped_reader_src(p_user, p_sy, p_sm, p_ey, p_em) s
          where s.work_origin = ir.match_value
        ) / v_total
      end as pct
    from public.identity_rules ir
    where ir.active = true
  ) c
  where c.pct >= c.min_affinity
  order by c.priority, c.pct desc, c.slug
  limit 1;

  if not found then
    return jsonb_build_object(
      'slug', null,
      'display_name', v_default,
      'source', 'default',
      'sufficient_data', true,
      'total_chapters', v_total,
      'affinity_percent', null,
      'match_kind', null
    );
  end if;

  return jsonb_build_object(
    'slug', r.slug,
    'display_name', r.display_name,
    'source', 'rule',
    'sufficient_data', true,
    'total_chapters', v_total,
    'affinity_percent', round(r.pct::numeric, 1),
    'match_kind', r.match_kind
  );
end;
$$;

create or replace function public.collection_resolve_reader_identity_label(
  p_user uuid default null,
  p_year integer default null,
  p_month integer default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  uid uuid := coalesce(p_user, auth.uid());
  win record;
begin
  if auth.uid() is null then raise exception 'UNAUTHORIZED'; end if;
  if uid is distinct from auth.uid() and not public.is_admin('superadmin') then
    raise exception 'FORBIDDEN';
  end if;
  if not public.collection_identity_enabled() then raise exception 'FEATURE_DISABLED'; end if;

  select * into win from public.collection_wrapped_window(p_year, p_month);
  return public.collection_identity_label_core(uid, win.sy, win.sm, win.ey, win.em)
    || jsonb_build_object('timezone', 'Asia/Bangkok', 'window', jsonb_build_object(
      'start_year', win.sy, 'start_month', win.sm, 'end_year', win.ey, 'end_month', win.em));
end;
$$;

revoke all on function public.collection_resolve_reader_identity_label(uuid, integer, integer) from public, anon, authenticated, service_role;
grant execute on function public.collection_resolve_reader_identity_label(uuid, integer, integer) to authenticated;

-- ── Reader period payload (monthly summary / yearly wrapped) ────────────────
create or replace function public.collection_reader_period_core(p_user uuid, p_kind text, p_key text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  b record;
  v_kind text := lower(trim(coalesce(p_kind, '')));
  v_unique integer;
  v_events integer;
  v_works integer;
  v_creators integer;
  v_manga integer;
  v_novel integer;
  v_orig integer;
  v_trans integer;
  v_uncat integer;
  v_new_works integer;
  v_days integer;
  v_cats jsonb;
  v_top_works jsonb;
  v_top_creators jsonb;
  v_monthly jsonb := null;
  v_busiest jsonb := null;
  v_first jsonb;
  v_ach_count integer;
  v_ach_items jsonb;
  v_items integer;
  v_label jsonb;
begin
  select * into b from public.collection_wrapped_period_bounds(v_kind, p_key);

  select
    count(distinct s.chapter_id)::integer,
    coalesce(sum(s.read_count), 0)::integer,
    count(distinct s.work_id)::integer,
    count(distinct s.author_id)::integer,
    (count(distinct s.chapter_id) filter (where s.content_type = 'manga'))::integer,
    (count(distinct s.chapter_id) filter (where s.content_type = 'novel'))::integer,
    (count(distinct s.work_id) filter (where s.work_origin = 'original'))::integer,
    (count(distinct s.work_id) filter (where s.work_origin = 'translation'))::integer,
    (count(distinct s.chapter_id) filter (where cardinality(s.category_slugs) = 0))::integer
  into v_unique, v_events, v_works, v_creators, v_manga, v_novel, v_orig, v_trans, v_uncat
  from public.collection_wrapped_reader_src(p_user, b.start_year, b.start_month, b.end_year, b.end_month) s;

  -- Works whose first-ever qualified month falls inside this window.
  select count(*)::integer into v_new_works
  from (
    select s.work_id, min(s.py * 100 + s.pm) as first_ym
    from public.collection_wrapped_reader_src(p_user, 2000, 1, 9999, 12) s
    group by s.work_id
  ) f
  where f.first_ym between (b.start_year * 100 + b.start_month) and (b.end_year * 100 + b.end_month);

  select count(distinct (r.qualified_at at time zone 'Asia/Bangkok')::date)::integer into v_days
  from public.reader_qualified_reads r
  where r.user_id = p_user
    and r.qualification_status = 'qualified'
    and r.qualified_at >= b.start_ts
    and r.qualified_at < b.end_ts;

  select coalesce(jsonb_agg(jsonb_build_object(
    'slug', t.category_slug, 'name', c.name, 'percent', t.percent
  ) order by t.percent desc, t.category_slug), '[]'::jsonb) into v_cats
  from (
    select w.category_slug, w.percent
    from public.collection_wrapped_category_weights(p_user, b.start_year, b.start_month, b.end_year, b.end_month) w
    limit 5
  ) t
  left join public.categories c on c.slug = t.category_slug;

  select coalesce(jsonb_agg(jsonb_build_object(
    'work_id', t.work_id, 'title', t.title, 'slug', t.slug, 'cover_path', t.cover_path,
    'unique_chapters', t.n
  ) order by t.n desc, t.title), '[]'::jsonb) into v_top_works
  from (
    select w.id as work_id, w.title, w.slug, w.cover_path, count(distinct s.chapter_id)::integer as n
    from public.collection_wrapped_reader_src(p_user, b.start_year, b.start_month, b.end_year, b.end_month) s
    join public.works w on w.id = s.work_id
    group by w.id, w.title, w.slug, w.cover_path
    order by n desc, w.title
    limit 5
  ) t;

  select coalesce(jsonb_agg(jsonb_build_object(
    'author_id', t.author_id, 'display_name', t.display_name, 'unique_chapters', t.n
  ) order by t.n desc, t.display_name), '[]'::jsonb) into v_top_creators
  from (
    select a.id as author_id, a.display_name, count(distinct s.chapter_id)::integer as n
    from public.collection_wrapped_reader_src(p_user, b.start_year, b.start_month, b.end_year, b.end_month) s
    join public.authors a on a.id = s.author_id
    group by a.id, a.display_name
    order by n desc, a.display_name
    limit 5
  ) t;

  if v_kind = 'year' then
    select coalesce(jsonb_agg(jsonb_build_object(
      'month', g.m, 'unique_chapters', coalesce(x.n, 0), 'read_events', coalesce(x.e, 0)
    ) order by g.m), '[]'::jsonb) into v_monthly
    from generate_series(1, 12) as g(m)
    left join (
      select s.pm, count(distinct s.chapter_id)::integer as n, sum(s.read_count)::integer as e
      from public.collection_wrapped_reader_src(p_user, b.start_year, b.start_month, b.end_year, b.end_month) s
      group by s.pm
    ) x on x.pm = g.m;

    select jsonb_build_object('month', x.pm, 'unique_chapters', x.n) into v_busiest
    from (
      select s.pm, count(distinct s.chapter_id)::integer as n
      from public.collection_wrapped_reader_src(p_user, b.start_year, b.start_month, b.end_year, b.end_month) s
      group by s.pm
      order by n desc, s.pm
      limit 1
    ) x
    where x.n > 0;
  end if;

  select jsonb_build_object(
    'qualified_at', r.qualified_at,
    'work_id', r.work_id,
    'work_title', w.title,
    'chapter_number', c.number
  ) into v_first
  from public.reader_qualified_reads r
  join public.works w on w.id = r.work_id
  join public.chapters c on c.id = r.chapter_id
  where r.user_id = p_user
    and r.qualification_status = 'qualified'
    and r.qualified_at >= b.start_ts
    and r.qualified_at < b.end_ts
  order by r.qualified_at asc
  limit 1;

  select
    count(*)::integer,
    coalesce(jsonb_agg(jsonb_build_object('code', d.code, 'title', d.title, 'granted_at', g.granted_at)
      order by g.granted_at) filter (where d.is_hidden = false), '[]'::jsonb)
  into v_ach_count, v_ach_items
  from public.achievement_grants g
  join public.achievement_defs d on d.id = g.achievement_id
  where g.user_id = p_user
    and g.granted_at >= b.start_ts
    and g.granted_at < b.end_ts;

  select count(*)::integer into v_items
  from public.collection_grant_events ge
  where ge.user_id = p_user
    and ge.granted_at >= b.start_ts
    and ge.granted_at < b.end_ts
    and not exists (select 1 from public.collection_grant_revocations rv where rv.grant_event_id = ge.id);

  v_label := public.collection_identity_label_core(p_user, b.start_year, b.start_month, b.end_year, b.end_month);

  return jsonb_build_object(
    'schema_version', 1,
    'audience', 'reader',
    'timezone', 'Asia/Bangkok',
    'source', 'reader_qualified_read_periods',
    'period', jsonb_build_object(
      'kind', v_kind,
      'key', p_key,
      'start', b.start_ts,
      'end', b.end_ts,
      'is_closed', b.is_closed
    ),
    'has_data', v_unique > 0,
    'totals', jsonb_build_object(
      'unique_chapters', v_unique,
      'read_events', v_events,
      'reread_events', greatest(v_events - v_unique, 0),
      'unique_works', v_works,
      'unique_creators', v_creators,
      'manga_chapters', v_manga,
      'novel_chapters', v_novel,
      'original_works', v_orig,
      'translation_works', v_trans,
      'new_works_discovered', v_new_works,
      'days_with_new_qualified_chapter', v_days
    ),
    'categories', v_cats,
    'uncategorized_chapters', v_uncat,
    'top_works', v_top_works,
    'top_creators', v_top_creators,
    'monthly', v_monthly,
    'busiest_month', v_busiest,
    'first_read', v_first,
    'achievements', jsonb_build_object('count', v_ach_count, 'items', v_ach_items),
    'collection', jsonb_build_object('items_acquired', v_items),
    'identity_label', v_label
  );
end;
$$;

create or replace function public.collection_wrapped_story_pages(p_core jsonb, p_year integer)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  ws public.wrapped_settings%rowtype;
  v_min integer;
  v_pages jsonb := jsonb_build_array(jsonb_build_object('kind', 'intro', 'year', p_year));
  v_totals jsonb := coalesce(p_core -> 'totals', '{}'::jsonb);
begin
  select * into ws from public.wrapped_settings where singleton = true;
  v_min := coalesce(ws.min_chapters_for_wrapped, 1);

  if coalesce((v_totals ->> 'unique_chapters')::integer, 0) < v_min then
    return v_pages || jsonb_build_array(jsonb_build_object('kind', 'empty', 'reason', 'insufficient_data'));
  end if;

  v_pages := v_pages || jsonb_build_array(jsonb_build_object('kind', 'total_reads', 'data', v_totals));

  if jsonb_array_length(coalesce(p_core -> 'categories', '[]'::jsonb)) > 0 then
    v_pages := v_pages || jsonb_build_array(jsonb_build_object(
      'kind', 'top_genres',
      'data', (select coalesce(jsonb_agg(x.e order by x.ord), '[]'::jsonb)
               from (select t.e, t.ord from jsonb_array_elements(p_core -> 'categories') with ordinality as t(e, ord)
                     order by t.ord limit 3) x)
    ));
  end if;

  if (p_core -> 'identity_label' ->> 'source') = 'rule' then
    v_pages := v_pages || jsonb_build_array(jsonb_build_object('kind', 'identity_label', 'data', p_core -> 'identity_label'));
  end if;

  if jsonb_array_length(coalesce(p_core -> 'top_works', '[]'::jsonb)) > 0 then
    v_pages := v_pages || jsonb_build_array(jsonb_build_object('kind', 'top_work', 'data', (p_core -> 'top_works') -> 0));
  end if;

  if jsonb_array_length(coalesce(p_core -> 'top_creators', '[]'::jsonb)) > 0 then
    v_pages := v_pages || jsonb_build_array(jsonb_build_object('kind', 'top_creator', 'data', (p_core -> 'top_creators') -> 0));
  end if;

  if p_core -> 'busiest_month' is not null and jsonb_typeof(p_core -> 'busiest_month') = 'object' then
    v_pages := v_pages || jsonb_build_array(jsonb_build_object('kind', 'busiest_month', 'data', p_core -> 'busiest_month'));
  end if;

  if p_core -> 'first_read' is not null and jsonb_typeof(p_core -> 'first_read') = 'object' then
    v_pages := v_pages || jsonb_build_array(jsonb_build_object('kind', 'first_read', 'data', p_core -> 'first_read'));
  end if;

  if coalesce((p_core -> 'achievements' ->> 'count')::integer, 0) > 0 then
    v_pages := v_pages || jsonb_build_array(jsonb_build_object('kind', 'achievements', 'data', p_core -> 'achievements'));
  end if;

  if coalesce((p_core -> 'collection' ->> 'items_acquired')::integer, 0) > 0 then
    v_pages := v_pages || jsonb_build_array(jsonb_build_object('kind', 'collection', 'data', p_core -> 'collection'));
  end if;

  return v_pages || jsonb_build_array(jsonb_build_object('kind', 'outro', 'year', p_year));
end;
$$;

-- Full payload per kind: month => summary, year => summary + story pages.
create or replace function public.collection_reader_period_payload(p_user uuid, p_kind text, p_key text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_core jsonb := public.collection_reader_period_core(p_user, p_kind, p_key);
begin
  if lower(trim(p_kind)) = 'year' then
    return v_core || jsonb_build_object('pages', public.collection_wrapped_story_pages(v_core, p_key::integer));
  end if;
  return v_core;
end;
$$;

-- ── Creator period payload (financial strictly separated) ───────────────────
create or replace function public.collection_creator_period_core(p_author uuid, p_kind text, p_key text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  b record;
  v_kind text := lower(trim(coalesce(p_kind, '')));
  v_works_pub integer;
  v_chapters_pub integer;
  v_new_followers integer;
  v_bookshelf integer;
  v_readers integer;
  v_chapters_read integer;
  v_events integer;
  v_top_works jsonb;
  v_cats jsonb;
  v_monthly jsonb := null;
  v_fin_by jsonb;
  v_fin_total numeric(18,2);
  v_fin_txs integer;
  v_supporters integer;
begin
  select * into b from public.collection_wrapped_period_bounds(v_kind, p_key);

  select count(*)::integer into v_works_pub
  from public.works w
  where w.author_id = p_author and w.status = 'published'
    and w.published_at >= b.start_ts and w.published_at < b.end_ts;

  select count(*)::integer into v_chapters_pub
  from public.chapters c
  join public.works w on w.id = c.work_id
  where w.author_id = p_author and c.status = 'published'
    and c.publish_at >= b.start_ts and c.publish_at < b.end_ts
    and c.publish_at <= now();

  select count(*)::integer into v_new_followers
  from public.author_follows af
  where af.author_id = p_author and af.created_at >= b.start_ts and af.created_at < b.end_ts;

  select count(*)::integer into v_bookshelf
  from public.bookshelf bs
  join public.works w on w.id = bs.work_id
  where w.author_id = p_author and bs.created_at >= b.start_ts and bs.created_at < b.end_ts;

  select
    count(distinct s.reader_id)::integer,
    count(distinct s.chapter_id)::integer,
    coalesce(sum(s.read_count), 0)::integer
  into v_readers, v_chapters_read, v_events
  from public.collection_wrapped_author_src(p_author, b.start_year, b.start_month, b.end_year, b.end_month) s;

  select coalesce(jsonb_agg(jsonb_build_object(
    'work_id', t.work_id, 'title', t.title, 'slug', t.slug,
    'unique_readers', t.readers, 'unique_chapters_read', t.chapters
  ) order by t.readers desc, t.title), '[]'::jsonb) into v_top_works
  from (
    select w.id as work_id, w.title, w.slug,
           count(distinct s.reader_id)::integer as readers,
           count(distinct s.chapter_id)::integer as chapters
    from public.collection_wrapped_author_src(p_author, b.start_year, b.start_month, b.end_year, b.end_month) s
    join public.works w on w.id = s.work_id
    group by w.id, w.title, w.slug
    order by readers desc, w.title
    limit 5
  ) t;

  select coalesce(jsonb_agg(jsonb_build_object(
    'slug', t.slug, 'name', c.name, 'unique_chapters', t.n, 'percent', t.pct
  ) order by t.n desc, t.slug), '[]'::jsonb) into v_cats
  from (
    select slug, count(distinct s.chapter_id)::integer as n,
           round(100.0 * count(distinct s.chapter_id) / nullif(sum(count(distinct s.chapter_id)) over (), 0), 2) as pct
    from public.collection_wrapped_author_src(p_author, b.start_year, b.start_month, b.end_year, b.end_month) s
    cross join lateral unnest(s.category_slugs) as slug
    where nullif(trim(slug), '') is not null
    group by slug
    order by n desc, slug
    limit 5
  ) t
  left join public.categories c on c.slug = t.slug;

  if v_kind = 'year' then
    select coalesce(jsonb_agg(jsonb_build_object(
      'month', g.m,
      'chapters_published', coalesce(cp.n, 0),
      'unique_readers', coalesce(rd.n, 0)
    ) order by g.m), '[]'::jsonb) into v_monthly
    from generate_series(1, 12) as g(m)
    left join (
      select extract(month from (c.publish_at at time zone 'Asia/Bangkok'))::integer as m, count(*)::integer as n
      from public.chapters c
      join public.works w on w.id = c.work_id
      where w.author_id = p_author and c.status = 'published'
        and c.publish_at >= b.start_ts and c.publish_at < b.end_ts and c.publish_at <= now()
      group by 1
    ) cp on cp.m = g.m
    left join (
      select s.pm as m, count(distinct s.reader_id)::integer as n
      from public.collection_wrapped_author_src(p_author, b.start_year, b.start_month, b.end_year, b.end_month) s
      group by s.pm
    ) rd on rd.m = g.m;
  end if;

  -- Financial (PRIVATE): writer_payable credits from real spend ledger kinds only.
  select
    coalesce(jsonb_object_agg(f.k, jsonb_build_object('transactions', f.n, 'coins', f.amt)), '{}'::jsonb),
    coalesce(sum(f.amt), 0)::numeric(18,2),
    coalesce(sum(f.n), 0)::integer
  into v_fin_by, v_fin_total, v_fin_txs
  from (
    select lt.kind::text as k, count(distinct cl.transaction_id)::integer as n, sum(cl.amount) as amt
    from public.coin_ledger cl
    join public.ledger_transactions lt on lt.id = cl.transaction_id
    where cl.account = 'writer_payable'
      and cl.author_id = p_author
      and cl.amount > 0
      and lt.kind::text in ('chapter_unlock', 'work_unlock', 'tip')
      and cl.created_at >= b.start_ts
      and cl.created_at < b.end_ts
    group by lt.kind::text
  ) f;

  select count(distinct wl.user_id)::integer into v_supporters
  from public.coin_ledger cl
  join public.ledger_transactions lt on lt.id = cl.transaction_id
  join public.coin_ledger wl on wl.transaction_id = cl.transaction_id and wl.account = 'wallet' and wl.amount < 0
  where cl.account = 'writer_payable'
    and cl.author_id = p_author
    and cl.amount > 0
    and lt.kind::text in ('chapter_unlock', 'work_unlock', 'tip')
    and cl.created_at >= b.start_ts
    and cl.created_at < b.end_ts;

  return jsonb_build_object(
    'schema_version', 1,
    'audience', 'creator',
    'timezone', 'Asia/Bangkok',
    'source', 'reader_qualified_read_periods+works+chapters+author_follows',
    'period', jsonb_build_object(
      'kind', v_kind, 'key', p_key, 'start', b.start_ts, 'end', b.end_ts, 'is_closed', b.is_closed
    ),
    'has_data', (v_works_pub + v_chapters_pub + v_readers + v_new_followers) > 0,
    'totals', jsonb_build_object(
      'works_published', v_works_pub,
      'chapters_published', v_chapters_pub,
      'new_followers', v_new_followers,
      'bookshelf_adds', v_bookshelf,
      'unique_readers', v_readers,
      'unique_chapters_read', v_chapters_read,
      'read_events', v_events
    ),
    'top_works', v_top_works,
    'fan_favorite_categories', v_cats,
    'monthly', v_monthly,
    'financial', jsonb_build_object(
      'private', true,
      'unit', 'coins',
      'gross_writer_credits', v_fin_total,
      'transactions', v_fin_txs,
      'supporters', v_supporters,
      'by_kind', v_fin_by
    )
  );
end;
$$;

-- ── Snapshot freezing ───────────────────────────────────────────────────────
create or replace function public.collection_freeze_reader_snapshot(p_user uuid, p_kind text, p_key text)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  b record;
  v_kind text := lower(trim(coalesce(p_kind, '')));
  v_id uuid;
begin
  select * into b from public.collection_wrapped_period_bounds(v_kind, p_key);
  if not b.is_closed then
    raise exception 'PERIOD_NOT_CLOSED';
  end if;

  select s.id into v_id
  from public.reading_period_snapshots s
  where s.user_id = p_user and s.period_kind = v_kind and s.period_key = p_key;
  if found then
    return v_id;
  end if;

  insert into public.reading_period_snapshots (user_id, period_kind, period_key, payload)
  values (p_user, v_kind, p_key, public.collection_reader_period_payload(p_user, v_kind, p_key))
  on conflict (user_id, period_kind, period_key) do nothing
  returning id into v_id;

  if v_id is null then
    select s.id into v_id
    from public.reading_period_snapshots s
    where s.user_id = p_user and s.period_kind = v_kind and s.period_key = p_key;
  end if;
  return v_id;
end;
$$;

create or replace function public.collection_freeze_creator_snapshot(p_author uuid, p_kind text, p_key text)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  b record;
  v_kind text := lower(trim(coalesce(p_kind, '')));
  v_id uuid;
  v_user uuid;
  v_core jsonb;
begin
  select * into b from public.collection_wrapped_period_bounds(v_kind, p_key);
  if not b.is_closed then
    raise exception 'PERIOD_NOT_CLOSED';
  end if;

  select a.user_id into strict v_user from public.authors a where a.id = p_author;

  select s.id into v_id
  from public.creator_period_snapshots s
  where s.author_id = p_author and s.period_kind = v_kind and s.period_key = p_key;
  if found then
    return v_id;
  end if;

  v_core := public.collection_creator_period_core(p_author, v_kind, p_key);

  insert into public.creator_period_snapshots (author_id, user_id, period_kind, period_key, payload, financial_payload)
  values (p_author, v_user, v_kind, p_key, v_core - 'financial', v_core -> 'financial')
  on conflict (author_id, period_kind, period_key) do nothing
  returning id into v_id;

  if v_id is null then
    select s.id into v_id
    from public.creator_period_snapshots s
    where s.author_id = p_author and s.period_kind = v_kind and s.period_key = p_key;
  end if;
  return v_id;
end;
$$;

create or replace function public.collection_snapshot_my_reading_period(p_kind text, p_key text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  v_kind text := lower(trim(coalesce(p_kind, '')));
  v_id uuid;
  s public.reading_period_snapshots%rowtype;
begin
  if uid is null then raise exception 'UNAUTHORIZED'; end if;
  if not public.collection_wrapped_enabled() then raise exception 'FEATURE_DISABLED'; end if;
  v_id := public.collection_freeze_reader_snapshot(uid, v_kind, p_key);
  select * into strict s from public.reading_period_snapshots where id = v_id;
  return jsonb_build_object(
    'id', s.id, 'period_kind', s.period_kind, 'period_key', s.period_key,
    'created_at', s.created_at, 'frozen', true, 'payload', s.payload
  );
end;
$$;

create or replace function public.collection_get_my_reading_snapshot(p_kind text, p_key text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  s public.reading_period_snapshots%rowtype;
begin
  if uid is null then raise exception 'UNAUTHORIZED'; end if;
  if not public.collection_wrapped_enabled() then raise exception 'FEATURE_DISABLED'; end if;
  select * into s from public.reading_period_snapshots
  where user_id = uid and period_kind = lower(trim(coalesce(p_kind, ''))) and period_key = coalesce(p_key, '');
  if not found then return null; end if;
  return jsonb_build_object(
    'id', s.id, 'period_kind', s.period_kind, 'period_key', s.period_key,
    'created_at', s.created_at, 'frozen', true, 'payload', s.payload
  );
end;
$$;

create or replace function public.collection_list_my_reading_snapshots(p_kind text default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null then raise exception 'UNAUTHORIZED'; end if;
  if not public.collection_wrapped_enabled() then raise exception 'FEATURE_DISABLED'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', s.id, 'period_kind', s.period_kind, 'period_key', s.period_key, 'created_at', s.created_at
    ) order by s.period_key desc)
    from public.reading_period_snapshots s
    where s.user_id = uid
      and (p_kind is null or s.period_kind = lower(trim(p_kind)))
  ), '[]'::jsonb);
end;
$$;

create or replace function public.collection_snapshot_my_creator_period(p_kind text, p_key text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  v_kind text := lower(trim(coalesce(p_kind, '')));
  v_author uuid;
  v_id uuid;
  s public.creator_period_snapshots%rowtype;
begin
  if uid is null then raise exception 'UNAUTHORIZED'; end if;
  if not public.collection_wrapped_enabled() then raise exception 'FEATURE_DISABLED'; end if;
  select a.id into v_author from public.authors a where a.user_id = uid;
  if v_author is null then raise exception 'AUTHOR_NOT_FOUND'; end if;
  v_id := public.collection_freeze_creator_snapshot(v_author, v_kind, p_key);
  select * into strict s from public.creator_period_snapshots where id = v_id;
  return jsonb_build_object(
    'id', s.id, 'author_id', s.author_id, 'period_kind', s.period_kind, 'period_key', s.period_key,
    'created_at', s.created_at, 'frozen', true,
    'payload', s.payload, 'financial', s.financial_payload
  );
end;
$$;

create or replace function public.collection_get_my_creator_snapshot(p_kind text, p_key text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  s public.creator_period_snapshots%rowtype;
begin
  if uid is null then raise exception 'UNAUTHORIZED'; end if;
  if not public.collection_wrapped_enabled() then raise exception 'FEATURE_DISABLED'; end if;
  select * into s from public.creator_period_snapshots
  where user_id = uid and period_kind = lower(trim(coalesce(p_kind, ''))) and period_key = coalesce(p_key, '');
  if not found then return null; end if;
  return jsonb_build_object(
    'id', s.id, 'author_id', s.author_id, 'period_kind', s.period_kind, 'period_key', s.period_key,
    'created_at', s.created_at, 'frozen', true,
    'payload', s.payload, 'financial', s.financial_payload
  );
end;
$$;

create or replace function public.collection_list_my_creator_snapshots(p_kind text default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null then raise exception 'UNAUTHORIZED'; end if;
  if not public.collection_wrapped_enabled() then raise exception 'FEATURE_DISABLED'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', s.id, 'author_id', s.author_id, 'period_kind', s.period_kind,
      'period_key', s.period_key, 'created_at', s.created_at
    ) order by s.period_key desc)
    from public.creator_period_snapshots s
    where s.user_id = uid
      and (p_kind is null or s.period_kind = lower(trim(p_kind)))
  ), '[]'::jsonb);
end;
$$;

-- Batch freeze for a CLOSED period (cron / admin). Only users/authors that actually have data.
create or replace function public.admin_freeze_period_snapshots(
  p_audience text,
  p_kind text,
  p_key text,
  p_limit integer default 500
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_aud text := lower(trim(coalesce(p_audience, '')));
  v_kind text := lower(trim(coalesce(p_kind, '')));
  v_limit integer := greatest(1, least(coalesce(p_limit, 500), 1000));
  b record;
  r record;
  v_done integer := 0;
begin
  if not public.is_admin('superadmin') then raise exception 'FORBIDDEN'; end if;
  if v_aud not in ('reader', 'creator') then raise exception 'INVALID_AUDIENCE'; end if;

  select * into b from public.collection_wrapped_period_bounds(v_kind, p_key);
  if not b.is_closed then raise exception 'PERIOD_NOT_CLOSED'; end if;

  if v_aud = 'reader' then
    for r in
      select distinct p.user_id as id
      from public.reader_qualified_read_periods p
      where (p.year * 100 + p.month) between (b.start_year * 100 + b.start_month) and (b.end_year * 100 + b.end_month)
        and not exists (
          select 1 from public.reading_period_snapshots s
          where s.user_id = p.user_id and s.period_kind = v_kind and s.period_key = p_key
        )
      limit v_limit
    loop
      perform public.collection_freeze_reader_snapshot(r.id, v_kind, p_key);
      v_done := v_done + 1;
    end loop;
  else
    for r in
      select a.id
      from public.authors a
      where exists (
          select 1 from public.reader_qualified_read_periods p
          where p.author_id = a.id
            and (p.year * 100 + p.month) between (b.start_year * 100 + b.start_month) and (b.end_year * 100 + b.end_month)
        )
        and not exists (
          select 1 from public.creator_period_snapshots s
          where s.author_id = a.id and s.period_kind = v_kind and s.period_key = p_key
        )
      limit v_limit
    loop
      perform public.collection_freeze_creator_snapshot(r.id, v_kind, p_key);
      v_done := v_done + 1;
    end loop;
  end if;

  insert into public.audit_log(actor_id, action, target_table, target_id, after_data)
  values (auth.uid(), 'ADMIN_FREEZE_PERIOD_SNAPSHOTS',
    case v_aud when 'reader' then 'reading_period_snapshots' else 'creator_period_snapshots' end,
    v_kind || ':' || p_key,
    jsonb_build_object('audience', v_aud, 'frozen', v_done, 'limit', v_limit));

  return jsonb_build_object('audience', v_aud, 'period_kind', v_kind, 'period_key', p_key,
    'frozen', v_done, 'limit', v_limit, 'may_have_more', v_done >= v_limit);
end;
$$;

-- ── Build RPCs (frozen snapshot wins; otherwise live from period records) ───
create or replace function public.collection_build_monthly_summary(
  p_user uuid,
  p_year integer,
  p_month integer
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  uid uuid := coalesce(p_user, auth.uid());
  v_key text;
  s public.reading_period_snapshots%rowtype;
begin
  if auth.uid() is null then raise exception 'UNAUTHORIZED'; end if;
  if uid is distinct from auth.uid() and not public.is_admin('superadmin') then
    raise exception 'FORBIDDEN';
  end if;
  if not public.collection_wrapped_enabled() then raise exception 'FEATURE_DISABLED'; end if;
  if p_year is null or p_month is null or p_month < 1 or p_month > 12 then
    raise exception 'INVALID_PERIOD';
  end if;

  v_key := lpad(p_year::text, 4, '0') || '-' || lpad(p_month::text, 2, '0');

  select * into s from public.reading_period_snapshots
  where user_id = uid and period_kind = 'month' and period_key = v_key;
  if found then
    return s.payload || jsonb_build_object('frozen', true, 'snapshot_id', s.id, 'snapshot_created_at', s.created_at);
  end if;

  return public.collection_reader_period_payload(uid, 'month', v_key) || jsonb_build_object('frozen', false);
end;
$$;

create or replace function public.collection_build_yearly_wrapped(p_user uuid, p_year integer)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  uid uuid := coalesce(p_user, auth.uid());
  v_key text;
  s public.reading_period_snapshots%rowtype;
begin
  if auth.uid() is null then raise exception 'UNAUTHORIZED'; end if;
  if uid is distinct from auth.uid() and not public.is_admin('superadmin') then
    raise exception 'FORBIDDEN';
  end if;
  if not public.collection_wrapped_enabled() then raise exception 'FEATURE_DISABLED'; end if;
  if p_year is null or p_year < 2000 or p_year > 9000 then
    raise exception 'INVALID_PERIOD';
  end if;

  v_key := lpad(p_year::text, 4, '0');

  select * into s from public.reading_period_snapshots
  where user_id = uid and period_kind = 'year' and period_key = v_key;
  if found then
    return s.payload || jsonb_build_object('frozen', true, 'snapshot_id', s.id, 'snapshot_created_at', s.created_at);
  end if;

  return public.collection_reader_period_payload(uid, 'year', v_key) || jsonb_build_object('frozen', false);
end;
$$;

-- p_author null => caller's own author. Owner or finance admin only; includes PRIVATE financial block.
create or replace function public.collection_build_creator_yearly_summary(p_author uuid, p_year integer)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  v_author uuid := p_author;
  a public.authors%rowtype;
  v_key text;
  s public.creator_period_snapshots%rowtype;
  v_core jsonb;
begin
  if uid is null then raise exception 'UNAUTHORIZED'; end if;
  if not public.collection_wrapped_enabled() then raise exception 'FEATURE_DISABLED'; end if;
  if p_year is null or p_year < 2000 or p_year > 9000 then
    raise exception 'INVALID_PERIOD';
  end if;

  if v_author is null then
    select x.id into v_author from public.authors x where x.user_id = uid;
  end if;
  if v_author is null then raise exception 'AUTHOR_NOT_FOUND'; end if;

  select * into a from public.authors where id = v_author;
  if not found then raise exception 'AUTHOR_NOT_FOUND'; end if;
  if a.user_id is distinct from uid and not public.is_admin('finance') then
    raise exception 'FORBIDDEN';
  end if;

  v_key := lpad(p_year::text, 4, '0');

  select * into s from public.creator_period_snapshots
  where author_id = v_author and period_kind = 'year' and period_key = v_key;
  if found then
    return s.payload || jsonb_build_object(
      'financial', s.financial_payload,
      'frozen', true, 'snapshot_id', s.id, 'snapshot_created_at', s.created_at,
      'author_id', v_author
    );
  end if;

  v_core := public.collection_creator_period_core(v_author, 'year', v_key);
  return v_core || jsonb_build_object('frozen', false, 'author_id', v_author);
end;
$$;

-- ── Identity card internals ─────────────────────────────────────────────────
create or replace function public.collection_identity_effective_fields(
  p_kind text,
  p_user uuid,
  p_vis jsonb,
  p_supported text[]
)
returns text[]
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  ps public.reader_privacy_settings%rowtype;
begin
  select * into ps from public.reader_privacy_settings where user_id = p_user;

  return coalesce(array(
    select f
    from unnest(public.collection_identity_allowed_fields(p_kind)) as f
    where f = any(coalesce(p_supported, '{}'::text[]))
      and coalesce(p_vis, '{}'::jsonb) -> f = 'true'::jsonb
      and (
        p_kind <> 'reader'
        or case f
             when 'stats' then ps.stats_public is true
             when 'achievements' then ps.achievements_public is true
             when 'top_categories' then ps.affinity_public is true
             else true
           end
      )
  ), '{}'::text[]);
end;
$$;

create or replace function public.collection_identity_cosmetic_json(p_user uuid, p_item uuid, p_type text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'slug', i.slug,
    'name', i.name,
    'rarity', i.rarity,
    'preview_path', coalesce(i.preview_object_path, i.asset_object_path)
  )
  from public.collection_items i
  where i.id = p_item
    and i.item_type = p_type
    and i.visibility = 'public'
    and i.review_status = 'approved'
    and i.asset_status = 'equippable'
    and public.collection_active_owns_item(p_user, i.id);
$$;

create or replace function public.collection_identity_default_card(p_kind text, p_user uuid, p_author uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'id', null,
    'user_id', p_user,
    'author_id', p_author,
    'template_id', null,
    'card_template_id', null,
    'visibility', 'private',
    'published_at', null,
    'field_visibility', (
      select jsonb_object_agg(f, f in ('display_name', 'avatar', 'cosmetics'))
      from unnest(public.collection_identity_allowed_fields(p_kind)) as f
    ),
    'stats_toggles', (
      select jsonb_object_agg(f, true)
      from unnest(public.collection_identity_allowed_stats(p_kind)) as f
    ),
    'featured_achievement_ids', '[]'::jsonb,
    'frame_item_id', null,
    'background_item_id', null,
    'badge_item_id', null,
    'title_item_id', null
  );
$$;

-- Single privacy-filtered renderer. Used for the public card AND the owner's preview, so what the
-- owner sees in preview is exactly what a visitor can ever see. No ids / internal data leak.
create or replace function public.collection_identity_render(p_kind text, p_card jsonb)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_user uuid := (p_card ->> 'user_id')::uuid;
  v_author uuid := nullif(p_card ->> 'author_id', '')::uuid;
  v_vis jsonb := coalesce(p_card -> 'field_visibility', '{}'::jsonb);
  v_stats jsonb := coalesce(p_card -> 'stats_toggles', '{}'::jsonb);
  v_feat uuid[] := coalesce(array(
    select e::uuid
    from jsonb_array_elements_text(coalesce(p_card -> 'featured_achievement_ids', '[]'::jsonb)) as e
  ), '{}'::uuid[]);
  it public.identity_templates%rowtype;
  ct public.card_templates%rowtype;
  v_have_it boolean;
  v_have_ct boolean;
  v_supported text[];
  v_fields text[];
  v_out jsonb := '{}'::jsonb;
  v_s jsonb;
  v_cos jsonb;
  v_ach jsonb;
  v_cats jsonb;
  prof public.profiles%rowtype;
  au public.authors%rowtype;
  eq public.collection_equipment%rowtype;
  win record;
  lbl jsonb;
begin
  select * into it
  from public.identity_templates t
  where t.id = nullif(p_card ->> 'template_id', '')::uuid and t.active = true and t.audience = p_kind;
  if not found then
    select * into it
    from public.identity_templates t
    where t.audience = p_kind and t.active = true
    order by (t.slug = 'default-' || p_kind) desc, t.created_at
    limit 1;
  end if;
  v_have_it := found;

  select * into ct
  from public.card_templates c
  where c.id = nullif(p_card ->> 'card_template_id', '')::uuid
    and c.active = true
    and c.kind = any(public.collection_identity_allowed_card_kinds(p_kind));
  if not found then
    select * into ct
    from public.card_templates c
    where c.active = true and c.kind = any(public.collection_identity_allowed_card_kinds(p_kind))
    order by (c.slug = 'twilight-default') desc, (c.kind = 'default') desc, c.created_at
    limit 1;
  end if;
  v_have_ct := found;

  if v_have_it and v_have_ct then
    v_supported := array(select f from unnest(it.supported_fields) as f where f = any(ct.supported_fields));
  elsif v_have_it then
    v_supported := it.supported_fields;
  elsif v_have_ct then
    v_supported := ct.supported_fields;
  else
    v_supported := public.collection_identity_allowed_fields(p_kind);
  end if;

  v_fields := public.collection_identity_effective_fields(p_kind, v_user, v_vis, v_supported);

  select * into prof from public.profiles where id = v_user;
  if p_kind = 'creator' then
    select * into au from public.authors where id = v_author;
  end if;

  if 'display_name' = any(v_fields) then
    v_out := v_out || jsonb_build_object('display_name',
      case when p_kind = 'creator' then au.display_name else prof.display_name end);
  end if;

  if 'avatar' = any(v_fields) then
    v_out := v_out || jsonb_build_object('avatar_url', prof.avatar_url);
  end if;

  if 'bio' = any(v_fields) and p_kind = 'creator' then
    v_out := v_out || jsonb_build_object('bio', au.bio);
  end if;

  if 'identity_label' = any(v_fields) and p_kind = 'reader' then
    select * into win from public.collection_wrapped_window(null, null);
    lbl := public.collection_identity_label_core(v_user, win.sy, win.sm, win.ey, win.em);
    v_out := v_out || jsonb_build_object('identity_label', jsonb_build_object(
      'slug', lbl -> 'slug', 'display_name', lbl -> 'display_name', 'source', lbl -> 'source'));
  end if;

  if 'member_since' = any(v_fields) then
    v_out := v_out || jsonb_build_object('member_since',
      to_char(
        (case when p_kind = 'creator' then coalesce(au.approved_at, au.created_at) else prof.created_at end)
          at time zone 'Asia/Bangkok',
        'YYYY-MM'));
  end if;

  if 'stats' = any(v_fields) then
    v_s := '{}'::jsonb;
    if p_kind = 'reader' then
      if v_stats -> 'unique_chapters' = 'true'::jsonb then
        v_s := v_s || jsonb_build_object('unique_chapters', (
          select count(*)::integer from public.reader_qualified_reads r
          where r.user_id = v_user and r.qualification_status = 'qualified'));
      end if;
      if v_stats -> 'unique_works' = 'true'::jsonb then
        v_s := v_s || jsonb_build_object('unique_works', (
          select count(distinct r.work_id)::integer from public.reader_qualified_reads r
          where r.user_id = v_user and r.qualification_status = 'qualified'));
      end if;
      if v_stats -> 'completed_works' = 'true'::jsonb then
        v_s := v_s || jsonb_build_object('completed_works', public.collection_reader_completed_work_count(v_user));
      end if;
      if v_stats -> 'creators_read' = 'true'::jsonb then
        v_s := v_s || jsonb_build_object('creators_read', (
          select count(distinct r.author_id)::integer from public.reader_qualified_reads r
          where r.user_id = v_user and r.qualification_status = 'qualified'));
      end if;
    else
      if v_stats -> 'published_works' = 'true'::jsonb then
        v_s := v_s || jsonb_build_object('published_works', (
          select count(*)::integer from public.works w where w.author_id = v_author and w.status = 'published'));
      end if;
      if v_stats -> 'published_chapters' = 'true'::jsonb then
        v_s := v_s || jsonb_build_object('published_chapters', (
          select count(*)::integer from public.chapters c
          join public.works w on w.id = c.work_id
          where w.author_id = v_author and c.status = 'published' and c.publish_at <= now()));
      end if;
      if v_stats -> 'completed_works' = 'true'::jsonb then
        v_s := v_s || jsonb_build_object('completed_works', (
          select count(*)::integer from public.works w
          where w.author_id = v_author and w.status = 'published' and w.completed is true));
      end if;
      if v_stats -> 'followers' = 'true'::jsonb then
        v_s := v_s || jsonb_build_object('followers', (
          select count(*)::integer from public.author_follows af where af.author_id = v_author));
      end if;
      if v_stats -> 'unique_readers' = 'true'::jsonb then
        v_s := v_s || jsonb_build_object('unique_readers', (
          select count(distinct r.user_id)::integer from public.reader_qualified_reads r
          where r.author_id = v_author and r.qualification_status = 'qualified'));
      end if;
    end if;
    v_out := v_out || jsonb_build_object('stats', v_s);
  end if;

  if 'top_categories' = any(v_fields) then
    if p_kind = 'reader' then
      select coalesce(jsonb_agg(jsonb_build_object('slug', t.category_slug, 'name', c.name)
        order by t.unique_chapter_count desc, t.category_slug), '[]'::jsonb) into v_cats
      from (
        select g.category_slug, g.unique_chapter_count
        from public.reader_genre_achievement_counts g
        where g.user_id = v_user
        order by g.unique_chapter_count desc, g.category_slug
        limit 3
      ) t
      left join public.categories c on c.slug = t.category_slug;
    else
      select coalesce(jsonb_agg(jsonb_build_object('name', t.category) order by t.n desc, t.category), '[]'::jsonb)
      into v_cats
      from (
        select w.category, count(*) as n
        from public.works w
        where w.author_id = v_author and w.status = 'published' and nullif(trim(w.category), '') is not null
        group by w.category
        order by n desc, w.category
        limit 3
      ) t;
    end if;
    v_out := v_out || jsonb_build_object('top_categories', v_cats);
  end if;

  if 'achievements' = any(v_fields) then
    select coalesce(jsonb_agg(jsonb_build_object(
      'code', d.code, 'title', d.title, 'icon_object_path', d.icon_object_path
    ) order by g.granted_at desc), '[]'::jsonb) into v_ach
    from public.achievement_grants g
    join public.achievement_defs d on d.id = g.achievement_id
    where g.user_id = v_user
      and d.id = any(v_feat)
      and d.is_active = true
      and d.is_hidden = false
      and d.audience in (p_kind, 'both');
    v_out := v_out || jsonb_build_object('achievements', v_ach);
  end if;

  if 'cosmetics' = any(v_fields) then
    select * into eq from public.collection_equipment where user_id = v_user;
    v_cos := jsonb_build_object(
      'frame', public.collection_identity_cosmetic_json(v_user,
        coalesce(nullif(p_card ->> 'frame_item_id', '')::uuid, eq.frame_item_id), 'profile_frame'),
      'background', public.collection_identity_cosmetic_json(v_user,
        coalesce(nullif(p_card ->> 'background_item_id', '')::uuid, eq.background_item_id), 'profile_background'),
      'badge', public.collection_identity_cosmetic_json(v_user,
        coalesce(nullif(p_card ->> 'badge_item_id', '')::uuid, eq.badge_item_id), 'achievement_badge'),
      'title', public.collection_identity_cosmetic_json(v_user,
        coalesce(nullif(p_card ->> 'title_item_id', '')::uuid, eq.title_item_id), 'profile_title')
    );
    v_out := v_out || jsonb_build_object('cosmetics', v_cos);
  end if;

  return v_out || jsonb_build_object(
    'kind', p_kind,
    'fields', to_jsonb(v_fields),
    'template', case when v_have_it then jsonb_build_object(
      'slug', it.slug, 'name', it.name, 'layout', it.layout, 'typography', it.typography,
      'color_theme', it.color_theme, 'branding', it.branding) else null end,
    'card_template', case when v_have_ct then jsonb_build_object(
      'slug', ct.slug, 'name', ct.name, 'kind', ct.kind, 'background_object_path', ct.background_object_path,
      'layout', ct.layout, 'typography', ct.typography, 'color_theme', ct.color_theme,
      'branding', ct.branding) else null end
  );
end;
$$;

create or replace function public.collection_identity_owner_view(p_kind text, p_user uuid, p_author uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_card jsonb;
  v_exists boolean;
  v_link text;
  v_render jsonb;
  v_toggled text[];
  v_eff text[];
  v_label jsonb := null;
  win record;
begin
  if p_kind = 'reader' then
    select to_jsonb(u) into v_card from public.user_identity_cards u where u.user_id = p_user;
  else
    select to_jsonb(c) into v_card from public.creator_identity_cards c where c.author_id = p_author;
  end if;
  v_exists := v_card is not null;
  if not v_exists then
    v_card := public.collection_identity_default_card(p_kind, p_user, p_author);
  end if;

  select l.token into v_link
  from public.public_share_links l
  where l.subject_kind = p_kind || '_identity_card'
    and l.subject_id = nullif(v_card ->> 'id', '')::uuid
    and l.revoked_at is null;

  v_render := public.collection_identity_render(p_kind, v_card);

  v_toggled := coalesce(array(
    select e.key from jsonb_each(coalesce(v_card -> 'field_visibility', '{}'::jsonb)) as e
    where e.value = 'true'::jsonb
  ), '{}'::text[]);
  v_eff := coalesce(array(select jsonb_array_elements_text(v_render -> 'fields')), '{}'::text[]);

  if p_kind = 'reader' then
    select * into win from public.collection_wrapped_window(null, null);
    v_label := public.collection_identity_label_core(p_user, win.sy, win.sm, win.ey, win.em);
  end if;

  return jsonb_build_object(
    'exists', v_exists,
    'kind', p_kind,
    'card', v_card - 'share_token',
    'share_token', case when (v_card ->> 'visibility') <> 'private' then v_link else null end,
    'suppressed_fields', to_jsonb(coalesce(array(
      select unnest(v_toggled) except select unnest(v_eff)
    ), '{}'::text[])),
    'identity_label', v_label,
    'preview', v_render
  );
end;
$$;

create or replace function public.collection_identity_ensure_card(p_kind text, p_user uuid, p_author uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_tpl uuid;
  v_card uuid;
  d jsonb := public.collection_identity_default_card(p_kind, p_user, p_author);
begin
  select t.id into v_tpl
  from public.identity_templates t
  where t.audience = p_kind and t.active = true
  order by (t.slug = 'default-' || p_kind) desc, t.created_at
  limit 1;

  select c.id into v_card
  from public.card_templates c
  where c.active = true and c.kind = any(public.collection_identity_allowed_card_kinds(p_kind))
  order by (c.slug = 'twilight-default') desc, (c.kind = 'default') desc, c.created_at
  limit 1;

  if p_kind = 'reader' then
    insert into public.user_identity_cards (user_id, template_id, card_template_id, field_visibility, stats_toggles)
    values (p_user, v_tpl, v_card, d -> 'field_visibility', d -> 'stats_toggles')
    on conflict (user_id) do nothing;
  else
    insert into public.creator_identity_cards (author_id, user_id, template_id, card_template_id, field_visibility, stats_toggles)
    values (p_author, p_user, v_tpl, v_card, d -> 'field_visibility', d -> 'stats_toggles')
    on conflict (author_id) do nothing;
  end if;
end;
$$;

-- Resolves caller context for a card kind; raises on missing author.
create or replace function public.collection_identity_context(p_kind text, p_user uuid)
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_author uuid;
begin
  if p_kind = 'creator' then
    select a.id into v_author from public.authors a where a.user_id = p_user;
    if v_author is null then raise exception 'AUTHOR_NOT_FOUND'; end if;
  end if;
  return v_author;
end;
$$;

-- ── Identity card RPCs (owner) ──────────────────────────────────────────────
create or replace function public.collection_get_my_identity_card(p_kind text default 'reader')
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  v_kind text;
  v_author uuid;
begin
  if uid is null then raise exception 'UNAUTHORIZED'; end if;
  if not public.collection_identity_enabled() then raise exception 'FEATURE_DISABLED'; end if;
  v_kind := public.collection_identity_normalize_kind(p_kind);
  v_author := public.collection_identity_context(v_kind, uid);
  return public.collection_identity_owner_view(v_kind, uid, v_author);
end;
$$;

-- Settings only. NEVER changes visibility / token / published_at (use publish / unpublish).
create or replace function public.collection_upsert_identity_card(
  p_kind text default 'reader',
  p_patch jsonb default '{}'::jsonb
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  v_kind text;
  v_author uuid;
  v_patch jsonb := coalesce(p_patch, '{}'::jsonb);
  v_cur jsonb;
  v_def jsonb;
  v_tpl uuid;
  v_ctpl uuid;
  v_vis jsonb;
  v_stats jsonb;
  v_feat uuid[];
  v_frame uuid;
  v_bg uuid;
  v_badge uuid;
  v_title uuid;
  v_item uuid;
  e record;
  v_allowed text[];
  v_allowed_stats text[];
  v_cnt integer;
begin
  if uid is null then raise exception 'UNAUTHORIZED'; end if;
  if not public.collection_identity_enabled() then raise exception 'FEATURE_DISABLED'; end if;
  if jsonb_typeof(v_patch) <> 'object' then raise exception 'INVALID_PATCH'; end if;

  v_kind := public.collection_identity_normalize_kind(p_kind);
  v_author := public.collection_identity_context(v_kind, uid);
  v_allowed := public.collection_identity_allowed_fields(v_kind);
  v_allowed_stats := public.collection_identity_allowed_stats(v_kind);

  perform public.collection_identity_ensure_card(v_kind, uid, v_author);

  if v_kind = 'reader' then
    select to_jsonb(u) into v_cur from public.user_identity_cards u where u.user_id = uid for update;
  else
    select to_jsonb(c) into v_cur from public.creator_identity_cards c where c.author_id = v_author for update;
  end if;
  v_def := public.collection_identity_default_card(v_kind, uid, v_author);

  v_tpl := nullif(v_cur ->> 'template_id', '')::uuid;
  v_ctpl := nullif(v_cur ->> 'card_template_id', '')::uuid;
  v_vis := coalesce(v_cur -> 'field_visibility', v_def -> 'field_visibility');
  v_stats := coalesce(v_cur -> 'stats_toggles', v_def -> 'stats_toggles');
  v_feat := coalesce(array(
    select x::uuid from jsonb_array_elements_text(coalesce(v_cur -> 'featured_achievement_ids', '[]'::jsonb)) as x
  ), '{}'::uuid[]);
  v_frame := nullif(v_cur ->> 'frame_item_id', '')::uuid;
  v_bg := nullif(v_cur ->> 'background_item_id', '')::uuid;
  v_badge := nullif(v_cur ->> 'badge_item_id', '')::uuid;
  v_title := nullif(v_cur ->> 'title_item_id', '')::uuid;

  if v_patch ? 'template_id' then
    v_tpl := nullif(v_patch ->> 'template_id', '')::uuid;
    if v_tpl is not null and not exists (
      select 1 from public.identity_templates t where t.id = v_tpl and t.active = true and t.audience = v_kind
    ) then
      raise exception 'TEMPLATE_NOT_AVAILABLE';
    end if;
  end if;

  if v_patch ? 'card_template_id' then
    v_ctpl := nullif(v_patch ->> 'card_template_id', '')::uuid;
    if v_ctpl is not null and not exists (
      select 1 from public.card_templates c
      where c.id = v_ctpl and c.active = true and c.kind = any(public.collection_identity_allowed_card_kinds(v_kind))
    ) then
      raise exception 'CARD_TEMPLATE_NOT_AVAILABLE';
    end if;
  end if;

  if v_patch ? 'field_visibility' then
    if jsonb_typeof(v_patch -> 'field_visibility') <> 'object' then
      raise exception 'INVALID_FIELD_VISIBILITY';
    end if;
    for e in select key as k, value as val from jsonb_each(v_patch -> 'field_visibility') loop
      if not (e.k = any(v_allowed)) then
        raise exception 'UNKNOWN_FIELD:%', e.k;
      end if;
      if jsonb_typeof(e.val) <> 'boolean' then
        raise exception 'INVALID_FIELD_VISIBILITY';
      end if;
      v_vis := v_vis || jsonb_build_object(e.k, e.val);
    end loop;
  end if;

  if v_patch ? 'stats_toggles' then
    if jsonb_typeof(v_patch -> 'stats_toggles') <> 'object' then
      raise exception 'INVALID_STATS_TOGGLES';
    end if;
    for e in select key as k, value as val from jsonb_each(v_patch -> 'stats_toggles') loop
      if not (e.k = any(v_allowed_stats)) then
        raise exception 'UNKNOWN_STAT:%', e.k;
      end if;
      if jsonb_typeof(e.val) <> 'boolean' then
        raise exception 'INVALID_STATS_TOGGLES';
      end if;
      v_stats := v_stats || jsonb_build_object(e.k, e.val);
    end loop;
  end if;

  if v_patch ? 'featured_achievement_ids' then
    if jsonb_typeof(v_patch -> 'featured_achievement_ids') <> 'array' then
      raise exception 'INVALID_FEATURED_ACHIEVEMENTS';
    end if;
    v_feat := coalesce(array(
      select distinct x::uuid from jsonb_array_elements_text(v_patch -> 'featured_achievement_ids') as x
    ), '{}'::uuid[]);
    if cardinality(v_feat) > 6 then raise exception 'TOO_MANY_FEATURED_ACHIEVEMENTS'; end if;
    select count(*)::integer into v_cnt
    from public.achievement_grants g
    join public.achievement_defs d on d.id = g.achievement_id
    where g.user_id = uid and d.id = any(v_feat) and d.is_hidden = false and d.audience in (v_kind, 'both');
    if v_cnt <> cardinality(v_feat) then raise exception 'ACHIEVEMENT_NOT_OWNED'; end if;
  end if;

  -- Cosmetic refs reuse collection ownership (re-verified at render). null clears => falls back to equipment.
  if v_patch ? 'frame_item_id' then
    v_item := nullif(v_patch ->> 'frame_item_id', '')::uuid;
    if v_item is not null and not (
      public.collection_active_owns_item(uid, v_item)
      and exists (select 1 from public.collection_items i where i.id = v_item and i.item_type = 'profile_frame')
    ) then raise exception 'OWNERSHIP_REQUIRED'; end if;
    v_frame := v_item;
  end if;
  if v_patch ? 'background_item_id' then
    v_item := nullif(v_patch ->> 'background_item_id', '')::uuid;
    if v_item is not null and not (
      public.collection_active_owns_item(uid, v_item)
      and exists (select 1 from public.collection_items i where i.id = v_item and i.item_type = 'profile_background')
    ) then raise exception 'OWNERSHIP_REQUIRED'; end if;
    v_bg := v_item;
  end if;
  if v_patch ? 'badge_item_id' then
    v_item := nullif(v_patch ->> 'badge_item_id', '')::uuid;
    if v_item is not null and not (
      public.collection_active_owns_item(uid, v_item)
      and exists (select 1 from public.collection_items i where i.id = v_item and i.item_type = 'achievement_badge')
    ) then raise exception 'OWNERSHIP_REQUIRED'; end if;
    v_badge := v_item;
  end if;
  if v_patch ? 'title_item_id' then
    v_item := nullif(v_patch ->> 'title_item_id', '')::uuid;
    if v_item is not null and not (
      public.collection_active_owns_item(uid, v_item)
      and exists (select 1 from public.collection_items i where i.id = v_item and i.item_type = 'profile_title')
    ) then raise exception 'OWNERSHIP_REQUIRED'; end if;
    v_title := v_item;
  end if;

  if v_kind = 'reader' then
    update public.user_identity_cards
    set template_id = v_tpl, card_template_id = v_ctpl,
        field_visibility = v_vis, stats_toggles = v_stats, featured_achievement_ids = v_feat,
        frame_item_id = v_frame, background_item_id = v_bg, badge_item_id = v_badge, title_item_id = v_title,
        updated_at = now()
    where user_id = uid;
  else
    update public.creator_identity_cards
    set template_id = v_tpl, card_template_id = v_ctpl,
        field_visibility = v_vis, stats_toggles = v_stats, featured_achievement_ids = v_feat,
        frame_item_id = v_frame, background_item_id = v_bg, badge_item_id = v_badge, title_item_id = v_title,
        updated_at = now()
    where author_id = v_author;
  end if;

  return public.collection_identity_owner_view(v_kind, uid, v_author);
end;
$$;

create or replace function public.collection_publish_identity_card(
  p_kind text default 'reader',
  p_visibility text default 'unlisted'
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  v_kind text;
  v_author uuid;
  v_vis text := lower(trim(coalesce(p_visibility, '')));
  v_card_id uuid;
  v_token text;
  ws public.wrapped_settings%rowtype;
  v_astatus text;
begin
  if uid is null then raise exception 'UNAUTHORIZED'; end if;
  if not public.collection_identity_enabled() then raise exception 'FEATURE_DISABLED'; end if;
  v_kind := public.collection_identity_normalize_kind(p_kind);
  if v_vis not in ('unlisted', 'public') then raise exception 'INVALID_VISIBILITY'; end if;

  select * into ws from public.wrapped_settings where singleton = true;
  if ws.share_links_enabled is not true then raise exception 'SHARING_DISABLED'; end if;

  perform 1 from public.profiles p where p.id = uid and p.status = 'active';
  if not found then raise exception 'ACCOUNT_INACTIVE'; end if;

  v_author := public.collection_identity_context(v_kind, uid);
  if v_kind = 'creator' then
    select a.status::text into v_astatus from public.authors a where a.id = v_author;
    if v_astatus is distinct from 'approved' then raise exception 'AUTHOR_NOT_APPROVED'; end if;
  end if;

  perform public.collection_identity_ensure_card(v_kind, uid, v_author);

  -- Row lock serialises concurrent publish / regenerate on the same card.
  if v_kind = 'reader' then
    select u.id into v_card_id from public.user_identity_cards u where u.user_id = uid for update;
  else
    select c.id into v_card_id from public.creator_identity_cards c where c.author_id = v_author for update;
  end if;

  select l.token into v_token
  from public.public_share_links l
  where l.subject_kind = v_kind || '_identity_card' and l.subject_id = v_card_id and l.revoked_at is null;

  if v_token is null then
    v_token := public.collection_wrapped_new_token();
    insert into public.public_share_links (token, subject_kind, subject_id, owner_user_id)
    values (v_token, v_kind || '_identity_card', v_card_id, uid);
  end if;

  if v_kind = 'reader' then
    update public.user_identity_cards
    set visibility = v_vis, share_token = v_token, published_at = coalesce(published_at, now()), updated_at = now()
    where id = v_card_id;
  else
    update public.creator_identity_cards
    set visibility = v_vis, share_token = v_token, published_at = coalesce(published_at, now()), updated_at = now()
    where id = v_card_id;
  end if;

  return public.collection_identity_owner_view(v_kind, uid, v_author);
end;
$$;

create or replace function public.collection_unpublish_identity_card(p_kind text default 'reader')
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  v_kind text;
  v_author uuid;
  v_card_id uuid;
begin
  if uid is null then raise exception 'UNAUTHORIZED'; end if;
  v_kind := public.collection_identity_normalize_kind(p_kind);
  v_author := public.collection_identity_context(v_kind, uid);

  if v_kind = 'reader' then
    select u.id into v_card_id from public.user_identity_cards u where u.user_id = uid for update;
  else
    select c.id into v_card_id from public.creator_identity_cards c where c.author_id = v_author for update;
  end if;

  if v_card_id is not null then
    update public.public_share_links
    set revoked_at = now(), revoked_reason = 'unpublished'
    where subject_kind = v_kind || '_identity_card' and subject_id = v_card_id and revoked_at is null;

    if v_kind = 'reader' then
      update public.user_identity_cards
      set visibility = 'private', share_token = null, published_at = null, updated_at = now()
      where id = v_card_id;
    else
      update public.creator_identity_cards
      set visibility = 'private', share_token = null, published_at = null, updated_at = now()
      where id = v_card_id;
    end if;
  end if;

  return public.collection_identity_owner_view(v_kind, uid, v_author);
end;
$$;

create or replace function public.collection_regenerate_identity_share_token(p_kind text default 'reader')
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  v_kind text;
  v_author uuid;
  v_card_id uuid;
  v_vis text;
  v_token text;
  ws public.wrapped_settings%rowtype;
begin
  if uid is null then raise exception 'UNAUTHORIZED'; end if;
  if not public.collection_identity_enabled() then raise exception 'FEATURE_DISABLED'; end if;
  v_kind := public.collection_identity_normalize_kind(p_kind);
  v_author := public.collection_identity_context(v_kind, uid);

  select * into ws from public.wrapped_settings where singleton = true;
  if ws.share_links_enabled is not true then raise exception 'SHARING_DISABLED'; end if;

  if v_kind = 'reader' then
    select u.id, u.visibility into v_card_id, v_vis from public.user_identity_cards u where u.user_id = uid for update;
  else
    select c.id, c.visibility into v_card_id, v_vis from public.creator_identity_cards c where c.author_id = v_author for update;
  end if;
  if v_card_id is null or v_vis = 'private' then raise exception 'NOT_PUBLISHED'; end if;

  update public.public_share_links
  set revoked_at = now(), revoked_reason = 'regenerated'
  where subject_kind = v_kind || '_identity_card' and subject_id = v_card_id and revoked_at is null;

  v_token := public.collection_wrapped_new_token();
  insert into public.public_share_links (token, subject_kind, subject_id, owner_user_id)
  values (v_token, v_kind || '_identity_card', v_card_id, uid);

  if v_kind = 'reader' then
    update public.user_identity_cards set share_token = v_token, updated_at = now() where id = v_card_id;
  else
    update public.creator_identity_cards set share_token = v_token, updated_at = now() where id = v_card_id;
  end if;

  return public.collection_identity_owner_view(v_kind, uid, v_author);
end;
$$;

-- Public read by token. Every failure mode (bad / revoked / private / disabled / suspended)
-- returns the same NOT_FOUND so tokens cannot be probed. Privacy filter runs on every call.
create or replace function public.collection_get_public_identity_card(p_token text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_token text := lower(trim(coalesce(p_token, '')));
  l public.public_share_links%rowtype;
  v_card jsonb;
  v_kind text;
  v_status text;
  ws public.wrapped_settings%rowtype;
begin
  if v_token !~ '^[a-f0-9]{64}$' then raise exception 'NOT_FOUND'; end if;
  if not public.collection_identity_enabled() then raise exception 'NOT_FOUND'; end if;

  select * into ws from public.wrapped_settings where singleton = true;
  if ws.share_links_enabled is not true then raise exception 'NOT_FOUND'; end if;

  select * into l from public.public_share_links where token = v_token and revoked_at is null;
  if not found then raise exception 'NOT_FOUND'; end if;

  if l.subject_kind = 'reader_identity_card' then
    v_kind := 'reader';
    select to_jsonb(u) into v_card from public.user_identity_cards u
    where u.id = l.subject_id and u.visibility in ('unlisted', 'public') and u.share_token = v_token;
  else
    v_kind := 'creator';
    select to_jsonb(c) into v_card from public.creator_identity_cards c
    where c.id = l.subject_id and c.visibility in ('unlisted', 'public') and c.share_token = v_token;
  end if;
  if v_card is null then raise exception 'NOT_FOUND'; end if;

  select p.status into v_status from public.profiles p where p.id = (v_card ->> 'user_id')::uuid;
  if v_status is distinct from 'active' then raise exception 'NOT_FOUND'; end if;

  if v_kind = 'creator' then
    select a.status::text into v_status from public.authors a where a.id = (v_card ->> 'author_id')::uuid;
    if v_status is distinct from 'approved' then raise exception 'NOT_FOUND'; end if;
  end if;

  return public.collection_identity_render(v_kind, v_card);
end;
$$;

-- ── Admin RPCs ──────────────────────────────────────────────────────────────
create or replace function public.admin_upsert_identity_template(
  p_id uuid default null,
  p_patch jsonb default '{}'::jsonb
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  cur public.identity_templates%rowtype;
  v_patch jsonb := coalesce(p_patch, '{}'::jsonb);
  v_slug text;
  v_name text;
  v_aud text;
  v_fields text[];
  v_out public.identity_templates%rowtype;
begin
  if not public.is_admin('superadmin') then raise exception 'FORBIDDEN'; end if;
  if jsonb_typeof(v_patch) <> 'object' then raise exception 'INVALID_PATCH'; end if;

  if p_id is not null then
    select * into cur from public.identity_templates where id = p_id for update;
    if not found then raise exception 'NOT_FOUND'; end if;
  end if;

  v_slug := lower(trim(coalesce(v_patch ->> 'slug', cur.slug, '')));
  v_name := trim(coalesce(v_patch ->> 'name', cur.name, ''));
  v_aud := lower(trim(coalesce(v_patch ->> 'audience', cur.audience, 'reader')));
  if v_slug = '' or v_name = '' then raise exception 'NAME_AND_SLUG_REQUIRED'; end if;
  if v_aud not in ('reader', 'creator') then raise exception 'INVALID_AUDIENCE'; end if;

  if v_patch ? 'supported_fields' then
    v_fields := public.collection_wrapped_text_array(v_patch -> 'supported_fields');
  else
    v_fields := coalesce(cur.supported_fields, public.collection_identity_allowed_fields(v_aud));
  end if;
  if not (v_fields <@ public.collection_identity_allowed_fields(v_aud)) then
    raise exception 'UNSUPPORTED_FIELD';
  end if;

  insert into public.identity_templates (
    id, slug, name, audience, layout, typography, color_theme, supported_fields, branding, active, created_by, updated_at
  )
  values (
    coalesce(p_id, gen_random_uuid()), v_slug, v_name, v_aud,
    public.collection_wrapped_patch_object(v_patch, 'layout', coalesce(cur.layout, '{}'::jsonb)),
    public.collection_wrapped_patch_object(v_patch, 'typography', coalesce(cur.typography, '{}'::jsonb)),
    public.collection_wrapped_patch_object(v_patch, 'color_theme', coalesce(cur.color_theme, '{}'::jsonb)),
    v_fields,
    public.collection_wrapped_patch_object(v_patch, 'branding', coalesce(cur.branding, '{}'::jsonb)),
    coalesce((v_patch ->> 'active')::boolean, cur.active, true),
    auth.uid(), now()
  )
  on conflict (id) do update
  set slug = excluded.slug, name = excluded.name, audience = excluded.audience,
      layout = excluded.layout, typography = excluded.typography, color_theme = excluded.color_theme,
      supported_fields = excluded.supported_fields, branding = excluded.branding,
      active = excluded.active, updated_at = now()
  returning * into v_out;

  insert into public.audit_log(actor_id, action, target_table, target_id, before_data, after_data)
  values (auth.uid(), 'ADMIN_UPSERT_IDENTITY_TEMPLATE', 'identity_templates', v_out.id::text,
    case when p_id is null then null else to_jsonb(cur) end, to_jsonb(v_out));

  return to_jsonb(v_out);
end;
$$;

create or replace function public.admin_upsert_identity_rule(
  p_id uuid default null,
  p_patch jsonb default '{}'::jsonb
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  cur public.identity_rules%rowtype;
  v_patch jsonb := coalesce(p_patch, '{}'::jsonb);
  v_slug text;
  v_name text;
  v_kind text;
  v_cat text;
  v_val text;
  v_out public.identity_rules%rowtype;
begin
  if not public.is_admin('superadmin') then raise exception 'FORBIDDEN'; end if;
  if jsonb_typeof(v_patch) <> 'object' then raise exception 'INVALID_PATCH'; end if;

  if p_id is not null then
    select * into cur from public.identity_rules where id = p_id for update;
    if not found then raise exception 'NOT_FOUND'; end if;
  end if;

  v_slug := lower(trim(coalesce(v_patch ->> 'slug', cur.slug, '')));
  v_name := trim(coalesce(v_patch ->> 'display_name', cur.display_name, ''));
  v_kind := lower(trim(coalesce(v_patch ->> 'match_kind', cur.match_kind, 'category')));
  if v_slug = '' or v_name = '' then raise exception 'NAME_AND_SLUG_REQUIRED'; end if;

  v_cat := case when v_patch ? 'category_slug'
    then nullif(lower(trim(v_patch ->> 'category_slug')), '') else cur.category_slug end;
  v_val := case when v_patch ? 'match_value'
    then nullif(lower(trim(v_patch ->> 'match_value')), '') else cur.match_value end;

  insert into public.identity_rules (
    id, slug, display_name, description, match_kind, category_slug, match_value,
    min_affinity, priority, active, created_by, updated_at
  )
  values (
    coalesce(p_id, gen_random_uuid()), v_slug, v_name,
    coalesce(v_patch ->> 'description', cur.description, ''),
    v_kind, v_cat, v_val,
    coalesce((v_patch ->> 'min_affinity')::numeric, cur.min_affinity, 30),
    coalesce((v_patch ->> 'priority')::integer, cur.priority, 100),
    coalesce((v_patch ->> 'active')::boolean, cur.active, true),
    auth.uid(), now()
  )
  on conflict (id) do update
  set slug = excluded.slug, display_name = excluded.display_name, description = excluded.description,
      match_kind = excluded.match_kind, category_slug = excluded.category_slug, match_value = excluded.match_value,
      min_affinity = excluded.min_affinity, priority = excluded.priority, active = excluded.active,
      updated_at = now()
  returning * into v_out;

  insert into public.audit_log(actor_id, action, target_table, target_id, before_data, after_data)
  values (auth.uid(), 'ADMIN_UPSERT_IDENTITY_RULE', 'identity_rules', v_out.id::text,
    case when p_id is null then null else to_jsonb(cur) end, to_jsonb(v_out));

  return to_jsonb(v_out);
end;
$$;

create or replace function public.admin_upsert_card_template(
  p_id uuid default null,
  p_patch jsonb default '{}'::jsonb
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  cur public.card_templates%rowtype;
  v_patch jsonb := coalesce(p_patch, '{}'::jsonb);
  v_slug text;
  v_name text;
  v_kind text;
  v_fields text[];
  v_bg text;
  v_out public.card_templates%rowtype;
begin
  if not public.is_admin('superadmin') then raise exception 'FORBIDDEN'; end if;
  if jsonb_typeof(v_patch) <> 'object' then raise exception 'INVALID_PATCH'; end if;

  if p_id is not null then
    select * into cur from public.card_templates where id = p_id for update;
    if not found then raise exception 'NOT_FOUND'; end if;
  end if;

  v_slug := lower(trim(coalesce(v_patch ->> 'slug', cur.slug, '')));
  v_name := trim(coalesce(v_patch ->> 'name', cur.name, ''));
  v_kind := lower(trim(coalesce(v_patch ->> 'kind', cur.kind, 'default')));
  if v_slug = '' or v_name = '' then raise exception 'NAME_AND_SLUG_REQUIRED'; end if;

  if v_patch ? 'supported_fields' then
    v_fields := public.collection_wrapped_text_array(v_patch -> 'supported_fields');
  else
    v_fields := coalesce(cur.supported_fields,
      public.collection_identity_allowed_fields('reader') || public.collection_identity_allowed_fields('creator'));
  end if;

  v_bg := case when v_patch ? 'background_object_path'
    then nullif(trim(v_patch ->> 'background_object_path'), '') else cur.background_object_path end;

  insert into public.card_templates (
    id, slug, name, kind, background_object_path, layout, typography, color_theme,
    supported_fields, branding, active, created_by, updated_at
  )
  values (
    coalesce(p_id, gen_random_uuid()), v_slug, v_name, v_kind, v_bg,
    public.collection_wrapped_patch_object(v_patch, 'layout', coalesce(cur.layout, '{}'::jsonb)),
    public.collection_wrapped_patch_object(v_patch, 'typography', coalesce(cur.typography, '{}'::jsonb)),
    public.collection_wrapped_patch_object(v_patch, 'color_theme', coalesce(cur.color_theme, '{}'::jsonb)),
    v_fields,
    public.collection_wrapped_patch_object(v_patch, 'branding', coalesce(cur.branding, '{}'::jsonb)),
    coalesce((v_patch ->> 'active')::boolean, cur.active, true),
    auth.uid(), now()
  )
  on conflict (id) do update
  set slug = excluded.slug, name = excluded.name, kind = excluded.kind,
      background_object_path = excluded.background_object_path,
      layout = excluded.layout, typography = excluded.typography, color_theme = excluded.color_theme,
      supported_fields = excluded.supported_fields, branding = excluded.branding,
      active = excluded.active, updated_at = now()
  returning * into v_out;

  insert into public.audit_log(actor_id, action, target_table, target_id, before_data, after_data)
  values (auth.uid(), 'ADMIN_UPSERT_CARD_TEMPLATE', 'card_templates', v_out.id::text,
    case when p_id is null then null else to_jsonb(cur) end, to_jsonb(v_out));

  return to_jsonb(v_out);
end;
$$;

create or replace function public.admin_list_identity_templates(
  p_audience text default null,
  p_limit integer default 200,
  p_offset integer default 0
)
returns setof public.identity_templates
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then raise exception 'FORBIDDEN'; end if;
  return query
  select t.*
  from public.identity_templates t
  where p_audience is null or trim(p_audience) = '' or t.audience = lower(trim(p_audience))
  order by t.audience, t.slug
  limit greatest(1, least(coalesce(p_limit, 200), 500))
  offset greatest(coalesce(p_offset, 0), 0);
end;
$$;

create or replace function public.admin_list_identity_rules(
  p_limit integer default 200,
  p_offset integer default 0
)
returns setof public.identity_rules
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then raise exception 'FORBIDDEN'; end if;
  return query
  select r.*
  from public.identity_rules r
  order by r.priority, r.slug
  limit greatest(1, least(coalesce(p_limit, 200), 500))
  offset greatest(coalesce(p_offset, 0), 0);
end;
$$;

create or replace function public.admin_list_card_templates(
  p_kind text default null,
  p_limit integer default 200,
  p_offset integer default 0
)
returns setof public.card_templates
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then raise exception 'FORBIDDEN'; end if;
  return query
  select c.*
  from public.card_templates c
  where p_kind is null or trim(p_kind) = '' or c.kind = lower(trim(p_kind))
  order by c.kind, c.slug
  limit greatest(1, least(coalesce(p_limit, 200), 500))
  offset greatest(coalesce(p_offset, 0), 0);
end;
$$;

-- p_patch null => read (any admin). Otherwise patch (superadmin). Flags live on collection_settings.
create or replace function public.admin_wrapped_settings(p_patch jsonb default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  cs public.collection_settings%rowtype;
  ws public.wrapped_settings%rowtype;
  v_before jsonb;
begin
  if p_patch is null then
    if not public.is_admin() then raise exception 'FORBIDDEN'; end if;
  else
    if not public.is_admin('superadmin') then raise exception 'FORBIDDEN'; end if;
    if jsonb_typeof(p_patch) <> 'object' then raise exception 'INVALID_PATCH'; end if;

    select * into strict cs from public.collection_settings where singleton = true for update;
    select * into strict ws from public.wrapped_settings where singleton = true for update;
    v_before := jsonb_build_object('identity_cards_enabled', cs.identity_cards_enabled,
      'reading_wrapped_enabled', cs.reading_wrapped_enabled, 'settings', to_jsonb(ws));

    update public.collection_settings
    set identity_cards_enabled = coalesce((p_patch ->> 'identity_cards_enabled')::boolean, identity_cards_enabled),
        reading_wrapped_enabled = coalesce((p_patch ->> 'reading_wrapped_enabled')::boolean, reading_wrapped_enabled),
        updated_at = now()
    where singleton = true;

    update public.wrapped_settings
    set min_chapters_for_label = coalesce((p_patch ->> 'min_chapters_for_label')::integer, min_chapters_for_label),
        min_chapters_for_wrapped = coalesce((p_patch ->> 'min_chapters_for_wrapped')::integer, min_chapters_for_wrapped),
        label_window_months = coalesce((p_patch ->> 'label_window_months')::integer, label_window_months),
        default_label_name = coalesce(nullif(trim(p_patch ->> 'default_label_name'), ''), default_label_name),
        share_links_enabled = coalesce((p_patch ->> 'share_links_enabled')::boolean, share_links_enabled),
        updated_at = now()
    where singleton = true;
  end if;

  select * into strict cs from public.collection_settings where singleton = true;
  select * into strict ws from public.wrapped_settings where singleton = true;

  if p_patch is not null then
    insert into public.audit_log(actor_id, action, target_table, target_id, before_data, after_data)
    values (auth.uid(), 'ADMIN_WRAPPED_SETTINGS', 'wrapped_settings', 'singleton', v_before,
      jsonb_build_object('identity_cards_enabled', cs.identity_cards_enabled,
        'reading_wrapped_enabled', cs.reading_wrapped_enabled, 'settings', to_jsonb(ws)));
  end if;

  return jsonb_build_object(
    'identity_cards_enabled', cs.identity_cards_enabled,
    'reading_wrapped_enabled', cs.reading_wrapped_enabled,
    'settings', to_jsonb(ws)
  );
end;
$$;

-- Moderation: force a card private and revoke its links (does not delete the owner's settings).
create or replace function public.admin_revoke_identity_card_share(
  p_kind text,
  p_subject uuid,
  p_reason text
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_kind text;
  v_reason text := trim(coalesce(p_reason, ''));
  v_links integer;
begin
  if not public.is_admin('superadmin') then raise exception 'FORBIDDEN'; end if;
  v_kind := public.collection_identity_normalize_kind(p_kind);
  if length(v_reason) < 3 or length(v_reason) > 200 then raise exception 'REASON_REQUIRED'; end if;

  update public.public_share_links
  set revoked_at = now(), revoked_reason = 'admin: ' || left(v_reason, 190)
  where subject_kind = v_kind || '_identity_card' and subject_id = p_subject and revoked_at is null;
  get diagnostics v_links = row_count;

  if v_kind = 'reader' then
    update public.user_identity_cards
    set visibility = 'private', share_token = null, published_at = null, updated_at = now()
    where id = p_subject;
  else
    update public.creator_identity_cards
    set visibility = 'private', share_token = null, published_at = null, updated_at = now()
    where id = p_subject;
  end if;

  insert into public.audit_log(actor_id, action, target_table, target_id, after_data)
  values (auth.uid(), 'ADMIN_REVOKE_IDENTITY_CARD_SHARE', 'public_share_links', p_subject::text,
    jsonb_build_object('kind', v_kind, 'reason', v_reason, 'links_revoked', v_links));

  return jsonb_build_object('kind', v_kind, 'subject_id', p_subject, 'links_revoked', v_links);
end;
$$;

-- ── Flags: client + admin settings (copy of 0094 + 2 flags) ─────────────────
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
      'supporter_cosmetics_bridge_enabled', false,
      'identity_cards_enabled', false,
      'reading_wrapped_enabled', false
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
    'supporter_cosmetics_bridge_enabled', coalesce(s.supporter_cosmetics_bridge_enabled, false),
    'identity_cards_enabled', coalesce(s.identity_cards_enabled, false),
    'reading_wrapped_enabled', coalesce(s.reading_wrapped_enabled, false)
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
      identity_cards_enabled = coalesce((p_patch->>'identity_cards_enabled')::boolean, identity_cards_enabled),
      reading_wrapped_enabled = coalesce((p_patch->>'reading_wrapped_enabled')::boolean, reading_wrapped_enabled),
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

-- ── Function privileges ─────────────────────────────────────────────────────
-- Default-deny everything new, then grant only the public/admin surface. Internal helpers
-- (collection_*_core, *_src, *_render, *_owner_view, freeze_*, etc.) stay callable only by
-- definer functions (owner). Pure immutable helpers are internal too.
do $$
declare
  fn text;
begin
  foreach fn in array array[
    'public.collection_identity_allowed_fields(text)',
    'public.collection_identity_allowed_stats(text)',
    'public.collection_identity_allowed_card_kinds(text)',
    'public.collection_identity_normalize_kind(text)',
    'public.collection_wrapped_new_token()',
    'public.collection_wrapped_patch_object(jsonb, text, jsonb)',
    'public.collection_wrapped_text_array(jsonb)',
    'public.collection_wrapped_period_bounds(text, text)',
    'public.collection_wrapped_snapshot_immutable()',
    'public.collection_wrapped_reader_src(uuid, integer, integer, integer, integer)',
    'public.collection_wrapped_author_src(uuid, integer, integer, integer, integer)',
    'public.collection_wrapped_category_weights(uuid, integer, integer, integer, integer)',
    'public.collection_wrapped_window(integer, integer)',
    'public.collection_identity_label_core(uuid, integer, integer, integer, integer)',
    'public.collection_reader_period_core(uuid, text, text)',
    'public.collection_wrapped_story_pages(jsonb, integer)',
    'public.collection_reader_period_payload(uuid, text, text)',
    'public.collection_creator_period_core(uuid, text, text)',
    'public.collection_freeze_reader_snapshot(uuid, text, text)',
    'public.collection_freeze_creator_snapshot(uuid, text, text)',
    'public.collection_identity_effective_fields(text, uuid, jsonb, text[])',
    'public.collection_identity_cosmetic_json(uuid, uuid, text)',
    'public.collection_identity_default_card(text, uuid, uuid)',
    'public.collection_identity_render(text, jsonb)',
    'public.collection_identity_owner_view(text, uuid, uuid)',
    'public.collection_identity_ensure_card(text, uuid, uuid)',
    'public.collection_identity_context(text, uuid)'
  ] loop
    execute format('revoke all on function %s from public, anon, authenticated, service_role', fn);
  end loop;
end;
$$;

-- Authenticated user surface
revoke all on function public.collection_get_my_identity_card(text) from public, anon, authenticated, service_role;
revoke all on function public.collection_upsert_identity_card(text, jsonb) from public, anon, authenticated, service_role;
revoke all on function public.collection_publish_identity_card(text, text) from public, anon, authenticated, service_role;
revoke all on function public.collection_unpublish_identity_card(text) from public, anon, authenticated, service_role;
revoke all on function public.collection_regenerate_identity_share_token(text) from public, anon, authenticated, service_role;
revoke all on function public.collection_build_monthly_summary(uuid, integer, integer) from public, anon, authenticated, service_role;
revoke all on function public.collection_build_yearly_wrapped(uuid, integer) from public, anon, authenticated, service_role;
revoke all on function public.collection_build_creator_yearly_summary(uuid, integer) from public, anon, authenticated, service_role;
revoke all on function public.collection_snapshot_my_reading_period(text, text) from public, anon, authenticated, service_role;
revoke all on function public.collection_get_my_reading_snapshot(text, text) from public, anon, authenticated, service_role;
revoke all on function public.collection_list_my_reading_snapshots(text) from public, anon, authenticated, service_role;
revoke all on function public.collection_snapshot_my_creator_period(text, text) from public, anon, authenticated, service_role;
revoke all on function public.collection_get_my_creator_snapshot(text, text) from public, anon, authenticated, service_role;
revoke all on function public.collection_list_my_creator_snapshots(text) from public, anon, authenticated, service_role;

grant execute on function public.collection_get_my_identity_card(text) to authenticated;
grant execute on function public.collection_upsert_identity_card(text, jsonb) to authenticated;
grant execute on function public.collection_publish_identity_card(text, text) to authenticated;
grant execute on function public.collection_unpublish_identity_card(text) to authenticated;
grant execute on function public.collection_regenerate_identity_share_token(text) to authenticated;
grant execute on function public.collection_build_monthly_summary(uuid, integer, integer) to authenticated;
grant execute on function public.collection_build_yearly_wrapped(uuid, integer) to authenticated;
grant execute on function public.collection_build_creator_yearly_summary(uuid, integer) to authenticated;
grant execute on function public.collection_snapshot_my_reading_period(text, text) to authenticated;
grant execute on function public.collection_get_my_reading_snapshot(text, text) to authenticated;
grant execute on function public.collection_list_my_reading_snapshots(text) to authenticated;
grant execute on function public.collection_snapshot_my_creator_period(text, text) to authenticated;
grant execute on function public.collection_get_my_creator_snapshot(text, text) to authenticated;
grant execute on function public.collection_list_my_creator_snapshots(text) to authenticated;

-- Public (anon) surface: token read only
revoke all on function public.collection_get_public_identity_card(text) from public, anon, authenticated, service_role;
grant execute on function public.collection_get_public_identity_card(text) to anon, authenticated;

-- Admin surface (role checks inside)
revoke all on function public.admin_upsert_identity_template(uuid, jsonb) from public, anon, authenticated, service_role;
revoke all on function public.admin_upsert_identity_rule(uuid, jsonb) from public, anon, authenticated, service_role;
revoke all on function public.admin_upsert_card_template(uuid, jsonb) from public, anon, authenticated, service_role;
revoke all on function public.admin_list_identity_templates(text, integer, integer) from public, anon, authenticated, service_role;
revoke all on function public.admin_list_identity_rules(integer, integer) from public, anon, authenticated, service_role;
revoke all on function public.admin_list_card_templates(text, integer, integer) from public, anon, authenticated, service_role;
revoke all on function public.admin_wrapped_settings(jsonb) from public, anon, authenticated, service_role;
revoke all on function public.admin_revoke_identity_card_share(text, uuid, text) from public, anon, authenticated, service_role;
revoke all on function public.admin_freeze_period_snapshots(text, text, text, integer) from public, anon, authenticated, service_role;

grant execute on function public.admin_upsert_identity_template(uuid, jsonb) to authenticated;
grant execute on function public.admin_upsert_identity_rule(uuid, jsonb) to authenticated;
grant execute on function public.admin_upsert_card_template(uuid, jsonb) to authenticated;
grant execute on function public.admin_list_identity_templates(text, integer, integer) to authenticated;
grant execute on function public.admin_list_identity_rules(integer, integer) to authenticated;
grant execute on function public.admin_list_card_templates(text, integer, integer) to authenticated;
grant execute on function public.admin_wrapped_settings(jsonb) to authenticated;
grant execute on function public.admin_revoke_identity_card_share(text, uuid, text) to authenticated;
grant execute on function public.admin_freeze_period_snapshots(text, text, text, integer) to authenticated;

notify pgrst, 'reload schema';

commit;
