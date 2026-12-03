begin;

-- Twilight Collection Phase 1 foundation.
-- Additive only: collection catalog, ownership, grants, equipment, settings, storage.
-- Do not modify financial logic or existing ranking behavior.

create table if not exists public.collection_settings (
  singleton boolean primary key default true check (singleton),
  collection_enabled boolean not null default false,
  profile_collection_picker_enabled boolean not null default false,
  qualified_reads_enabled boolean not null default false,
  max_asset_bytes integer not null default 5242880 check (max_asset_bytes between 262144 and 10485760),
  frame_max_width integer not null default 1024 check (frame_max_width between 64 and 4096),
  frame_max_height integer not null default 1024 check (frame_max_height between 64 and 4096),
  background_max_width integer not null default 2048 check (background_max_width between 64 and 4096),
  background_max_height integer not null default 2048 check (background_max_height between 64 and 4096),
  manga_threshold numeric(4,3) not null default 0.700 check (manga_threshold between 0.05 and 0.99),
  novel_threshold numeric(4,3) not null default 0.800 check (novel_threshold between 0.05 and 0.99),
  short_novel_chars integer not null default 1200 check (short_novel_chars between 100 and 100000),
  short_manga_pages integer not null default 3 check (short_manga_pages between 1 and 100),
  min_session_seconds_manga integer not null default 6 check (min_session_seconds_manga between 0 and 3600),
  min_session_seconds_novel integer not null default 12 check (min_session_seconds_novel between 0 and 3600),
  min_session_seconds_short integer not null default 4 check (min_session_seconds_short between 0 and 3600),
  qualification_rule_version integer not null default 1 check (qualification_rule_version between 1 and 9999),
  updated_at timestamptz not null default now()
);

insert into public.collection_settings (singleton)
values (true)
on conflict (singleton) do nothing;

alter table public.collection_settings enable row level security;

drop policy if exists collection_settings_admin_read on public.collection_settings;
create policy collection_settings_admin_read on public.collection_settings
  for select to authenticated
  using (public.is_admin());

create table if not exists public.collection_items (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9][a-z0-9-]{1,159}$'),
  name text not null check (length(trim(name)) between 1 and 120),
  description text not null default '' check (length(description) <= 4000),
  item_type text not null check (item_type in ('profile_frame', 'profile_background', 'achievement_badge', 'profile_title')),
  rarity text not null default 'common' check (rarity in ('common', 'uncommon', 'rare', 'epic', 'legendary')),
  is_limited boolean not null default false,
  source_kind text not null default 'admin' check (source_kind in ('admin', 'legacy', 'supporter', 'achievement', 'creator_reward', 'event', 'migration', 'manual')),
  creator_user_id uuid references public.profiles(id),
  related_work_id uuid references public.works(id),
  related_category_slugs text[] not null default '{}' check (array_position(related_category_slugs, '') is null),
  preview_object_path text,
  thumbnail_object_path text,
  asset_object_path text,
  visibility text not null default 'public' check (visibility in ('public', 'hidden', 'private_legacy')),
  review_status text not null default 'approved' check (review_status in ('draft', 'pending_review', 'approved', 'rejected', 'suspended')),
  distribution_status text not null default 'distributing' check (distribution_status in ('not_started', 'distributing', 'stopped', 'ended')),
  asset_status text not null default 'equippable' check (asset_status in ('equippable', 'unequippable', 'revoked_display')),
  metadata jsonb not null default '{}'::jsonb,
  suspended_reason text,
  created_by uuid references public.profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (preview_object_path is null or preview_object_path !~ '(^/|\\.\\.)'),
  check (thumbnail_object_path is null or thumbnail_object_path !~ '(^/|\\.\\.)'),
  check (asset_object_path is null or asset_object_path !~ '(^/|\\.\\.)')
);

create index if not exists collection_items_type_idx
  on public.collection_items (item_type, rarity, is_limited);

create index if not exists collection_items_visibility_idx
  on public.collection_items (visibility, review_status, distribution_status, asset_status, updated_at desc);

create index if not exists collection_items_creator_idx
  on public.collection_items (creator_user_id, created_at desc);

alter table public.collection_items enable row level security;

drop policy if exists collection_items_public_read on public.collection_items;
create policy collection_items_public_read on public.collection_items
  for select
  using (
    visibility = 'public'
    and review_status = 'approved'
    and asset_status <> 'revoked_display'
  );

create table if not exists public.collection_grant_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id),
  item_id uuid not null references public.collection_items(id),
  source_kind text not null check (source_kind in ('admin_manual', 'legacy_migrate', 'supporter_migrate', 'achievement', 'creator_reward', 'event', 'system')),
  source_ref text,
  idempotency_key uuid not null unique,
  actor_id uuid references public.profiles(id),
  reason text,
  granted_at timestamptz not null default now(),
  payload jsonb not null default '{}'::jsonb
);

create index if not exists collection_grant_events_user_idx
  on public.collection_grant_events (user_id, granted_at desc);

create index if not exists collection_grant_events_item_idx
  on public.collection_grant_events (item_id, granted_at desc);

alter table public.collection_grant_events enable row level security;

drop policy if exists collection_grant_events_self_read on public.collection_grant_events;
create policy collection_grant_events_self_read on public.collection_grant_events
  for select to authenticated
  using (user_id = auth.uid());

create table if not exists public.collection_grant_revocations (
  id uuid primary key default gen_random_uuid(),
  grant_event_id uuid not null unique references public.collection_grant_events(id),
  revoked_by uuid not null references public.profiles(id),
  reason text not null check (length(trim(reason)) between 3 and 1000),
  revoked_at timestamptz not null default now()
);

alter table public.collection_grant_revocations enable row level security;

create table if not exists public.collection_ownership (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id),
  item_id uuid not null references public.collection_items(id),
  ownership_status text not null default 'active' check (ownership_status in ('active', 'revoked')),
  active_grant_count integer not null default 1 check (active_grant_count >= 0),
  is_private_legacy boolean not null default false,
  acquired_at timestamptz not null default now(),
  last_granted_at timestamptz not null default now(),
  revoked_at timestamptz,
  revoked_by uuid references public.profiles(id),
  revoke_reason text,
  metadata jsonb not null default '{}'::jsonb
);

create unique index if not exists collection_ownership_active_uniq
  on public.collection_ownership (user_id, item_id)
  where ownership_status = 'active';

create index if not exists collection_ownership_user_idx
  on public.collection_ownership (user_id, last_granted_at desc);

alter table public.collection_ownership enable row level security;

drop policy if exists collection_ownership_self_read on public.collection_ownership;
create policy collection_ownership_self_read on public.collection_ownership
  for select to authenticated
  using (user_id = auth.uid());

create table if not exists public.collection_equipment (
  user_id uuid primary key references public.profiles(id),
  frame_item_id uuid references public.collection_items(id),
  background_item_id uuid references public.collection_items(id),
  badge_item_id uuid references public.collection_items(id),
  title_item_id uuid references public.collection_items(id),
  updated_at timestamptz not null default now()
);

alter table public.collection_equipment enable row level security;

drop policy if exists collection_equipment_self_read on public.collection_equipment;
create policy collection_equipment_self_read on public.collection_equipment
  for select to authenticated
  using (user_id = auth.uid());

create or replace function public.collection_normalize_slug_array(p_values text[])
returns text[]
language sql
immutable
as $$
  select coalesce(
    array(
      select distinct lower(trim(v))
      from unnest(coalesce(p_values, '{}'::text[])) as v
      where nullif(trim(v), '') is not null
      order by 1
    ),
    '{}'::text[]
  );
$$;

create or replace function public.collection_active_owns_item(p_user uuid, p_item uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists(
    select 1
    from public.collection_ownership o
    join public.collection_items i on i.id = o.item_id
    where o.user_id = p_user
      and o.item_id = p_item
      and o.ownership_status = 'active'
      and i.asset_status = 'equippable'
  );
$$;

create or replace function public.collection_force_safe_defaults(p_user uuid, p_item uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.collection_equipment
  set frame_item_id = case when frame_item_id = p_item then null else frame_item_id end,
      background_item_id = case when background_item_id = p_item then null else background_item_id end,
      badge_item_id = case when badge_item_id = p_item then null else badge_item_id end,
      title_item_id = case when title_item_id = p_item then null else title_item_id end,
      updated_at = now()
  where user_id = p_user
    and (
      frame_item_id = p_item
      or background_item_id = p_item
      or badge_item_id = p_item
      or title_item_id = p_item
    );
end;
$$;

create or replace function public.collection_get_settings()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.collection_settings%rowtype;
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN';
  end if;
  select * into strict s from public.collection_settings where singleton = true;
  return to_jsonb(s);
end;
$$;

revoke all on function public.collection_get_settings() from public, anon, authenticated, service_role;
grant execute on function public.collection_get_settings() to authenticated;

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

revoke all on function public.admin_update_collection_settings(jsonb) from public, anon, authenticated, service_role;
grant execute on function public.admin_update_collection_settings(jsonb) to authenticated;

create or replace function public.admin_upsert_collection_item(
  p_item_id uuid default null,
  p_patch jsonb default '{}'::jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid := coalesce(p_item_id, gen_random_uuid());
  v_slug text := lower(trim(coalesce(p_patch->>'slug', '')));
  v_name text := trim(coalesce(p_patch->>'name', ''));
  v_description text := coalesce(p_patch->>'description', '');
  v_item_type text := lower(trim(coalesce(p_patch->>'item_type', 'profile_frame')));
  v_rarity text := lower(trim(coalesce(p_patch->>'rarity', 'common')));
  v_source_kind text := lower(trim(coalesce(p_patch->>'source_kind', 'admin')));
  v_visibility text := lower(trim(coalesce(p_patch->>'visibility', 'public')));
  v_review_status text := lower(trim(coalesce(p_patch->>'review_status', 'approved')));
  v_distribution_status text := lower(trim(coalesce(p_patch->>'distribution_status', 'distributing')));
  v_asset_status text := lower(trim(coalesce(p_patch->>'asset_status', 'equippable')));
  row public.collection_items%rowtype;
begin
  if not public.is_admin('superadmin') then
    raise exception 'FORBIDDEN';
  end if;

  if v_slug = '' or v_name = '' then
    raise exception 'NAME_AND_SLUG_REQUIRED';
  end if;

  insert into public.collection_items (
    id, slug, name, description, item_type, rarity, is_limited, source_kind,
    creator_user_id, related_work_id, related_category_slugs,
    preview_object_path, thumbnail_object_path, asset_object_path,
    visibility, review_status, distribution_status, asset_status,
    metadata, suspended_reason, created_by, updated_at
  )
  values (
    v_id,
    v_slug,
    v_name,
    v_description,
    v_item_type,
    v_rarity,
    coalesce((p_patch->>'is_limited')::boolean, false),
    v_source_kind,
    nullif(p_patch->>'creator_user_id', '')::uuid,
    nullif(p_patch->>'related_work_id', '')::uuid,
    public.collection_normalize_slug_array(
      coalesce(array(select jsonb_array_elements_text(coalesce(p_patch->'related_category_slugs', '[]'::jsonb))), '{}'::text[])
    ),
    nullif(trim(coalesce(p_patch->>'preview_object_path', '')), ''),
    nullif(trim(coalesce(p_patch->>'thumbnail_object_path', '')), ''),
    nullif(trim(coalesce(p_patch->>'asset_object_path', '')), ''),
    v_visibility,
    v_review_status,
    v_distribution_status,
    v_asset_status,
    coalesce(p_patch->'metadata', '{}'::jsonb),
    nullif(trim(coalesce(p_patch->>'suspended_reason', '')), ''),
    auth.uid(),
    now()
  )
  on conflict (id) do update
  set slug = excluded.slug,
      name = excluded.name,
      description = excluded.description,
      item_type = excluded.item_type,
      rarity = excluded.rarity,
      is_limited = excluded.is_limited,
      source_kind = excluded.source_kind,
      creator_user_id = excluded.creator_user_id,
      related_work_id = excluded.related_work_id,
      related_category_slugs = excluded.related_category_slugs,
      preview_object_path = excluded.preview_object_path,
      thumbnail_object_path = excluded.thumbnail_object_path,
      asset_object_path = excluded.asset_object_path,
      visibility = excluded.visibility,
      review_status = excluded.review_status,
      distribution_status = excluded.distribution_status,
      asset_status = excluded.asset_status,
      metadata = excluded.metadata,
      suspended_reason = excluded.suspended_reason,
      updated_at = now()
  returning * into row;

  if row.asset_status = 'revoked_display' then
    perform public.collection_force_safe_defaults(o.user_id, row.id)
    from public.collection_ownership o
    where o.item_id = row.id
      and o.ownership_status = 'active';
  end if;

  insert into public.audit_log(actor_id, action, target_table, target_id, after_data)
  values (auth.uid(), 'ADMIN_UPSERT_COLLECTION_ITEM', 'collection_items', row.id::text, to_jsonb(row));

  return to_jsonb(row);
end;
$$;

revoke all on function public.admin_upsert_collection_item(uuid, jsonb) from public, anon, authenticated, service_role;
grant execute on function public.admin_upsert_collection_item(uuid, jsonb) to authenticated;

create or replace function public.admin_list_collection_items(
  p_query text default null,
  p_item_type text default null,
  p_limit integer default 200,
  p_offset integer default 0
)
returns setof public.collection_items
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN';
  end if;

  return query
  select i.*
  from public.collection_items i
  where (p_query is null or trim(p_query) = '' or i.slug ilike '%' || trim(p_query) || '%' or i.name ilike '%' || trim(p_query) || '%')
    and (p_item_type is null or trim(p_item_type) = '' or i.item_type = p_item_type)
  order by i.updated_at desc, i.created_at desc
  limit greatest(1, least(coalesce(p_limit, 200), 500))
  offset greatest(coalesce(p_offset, 0), 0);
end;
$$;

revoke all on function public.admin_list_collection_items(text, text, integer, integer) from public, anon, authenticated, service_role;
grant execute on function public.admin_list_collection_items(text, text, integer, integer) to authenticated;

create or replace function public.collection_grant_item(
  p_user uuid,
  p_item uuid,
  p_source_kind text default 'admin_manual',
  p_source_ref text default null,
  p_reason text default null,
  p_idempotency_key uuid default null,
  p_is_private_legacy boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_key uuid := coalesce(p_idempotency_key, gen_random_uuid());
  v_grant public.collection_grant_events%rowtype;
  v_item public.collection_items%rowtype;
  v_ownership public.collection_ownership%rowtype;
begin
  if not public.is_admin('superadmin') then
    raise exception 'FORBIDDEN';
  end if;

  select * into strict v_item
  from public.collection_items
  where id = p_item;

  insert into public.collection_grant_events (
    user_id, item_id, source_kind, source_ref, idempotency_key, actor_id, reason,
    payload
  )
  values (
    p_user, p_item, p_source_kind, p_source_ref, v_key, auth.uid(), p_reason,
    jsonb_build_object('private_legacy', p_is_private_legacy)
  )
  on conflict (idempotency_key) do nothing
  returning * into v_grant;

  if not found then
    select * into strict v_grant
    from public.collection_grant_events
    where idempotency_key = v_key;
    select * into v_ownership
    from public.collection_ownership
    where user_id = p_user
      and item_id = p_item
      and ownership_status = 'active';
    return jsonb_build_object(
      'grant_id', v_grant.id,
      'ownership_id', v_ownership.id,
      'user_id', p_user,
      'item_id', p_item,
      'active_grant_count', coalesce(v_ownership.active_grant_count, 0),
      'replayed', true
    );
  end if;

  update public.collection_ownership
  set active_grant_count = active_grant_count + 1,
      last_granted_at = now(),
      ownership_status = 'active',
      revoked_at = null,
      revoked_by = null,
      revoke_reason = null,
      is_private_legacy = collection_ownership.is_private_legacy or p_is_private_legacy
  where user_id = p_user
    and item_id = p_item
    and ownership_status = 'active'
  returning * into v_ownership;

  if not found then
    insert into public.collection_ownership (
      user_id, item_id, ownership_status, active_grant_count, is_private_legacy,
      acquired_at, last_granted_at
    )
    values (
      p_user, p_item, 'active', 1, p_is_private_legacy, now(), now()
    )
    returning * into v_ownership;
  end if;

  insert into public.audit_log(actor_id, action, target_table, target_id, after_data)
  values (
    auth.uid(),
    'ADMIN_GRANT_COLLECTION_ITEM',
    'collection_ownership',
    coalesce(v_ownership.id::text, p_user::text || ':' || p_item::text),
    jsonb_build_object('grant_id', v_grant.id, 'user_id', p_user, 'item_id', p_item, 'source_kind', p_source_kind)
  );

  return jsonb_build_object(
    'grant_id', v_grant.id,
    'ownership_id', v_ownership.id,
    'user_id', p_user,
    'item_id', p_item,
    'active_grant_count', v_ownership.active_grant_count,
    'replayed', false
  );
end;
$$;

revoke all on function public.collection_grant_item(uuid, uuid, text, text, text, uuid, boolean) from public, anon, authenticated, service_role;
grant execute on function public.collection_grant_item(uuid, uuid, text, text, text, uuid, boolean) to authenticated;

create or replace function public.admin_revoke_collection_grant(
  p_grant_id uuid,
  p_reason text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  g public.collection_grant_events%rowtype;
  o public.collection_ownership%rowtype;
begin
  if not public.is_admin('superadmin') then
    raise exception 'FORBIDDEN';
  end if;
  if p_reason is null or length(trim(p_reason)) < 3 then
    raise exception 'REASON_REQUIRED';
  end if;

  select * into strict g
  from public.collection_grant_events
  where id = p_grant_id;

  insert into public.collection_grant_revocations (grant_event_id, revoked_by, reason)
  values (g.id, auth.uid(), trim(p_reason))
  on conflict (grant_event_id) do nothing;

  update public.collection_ownership
  set active_grant_count = greatest(active_grant_count - 1, 0),
      ownership_status = case when greatest(active_grant_count - 1, 0) > 0 then ownership_status else 'revoked' end,
      revoked_at = case when greatest(active_grant_count - 1, 0) > 0 then revoked_at else now() end,
      revoked_by = case when greatest(active_grant_count - 1, 0) > 0 then revoked_by else auth.uid() end,
      revoke_reason = case when greatest(active_grant_count - 1, 0) > 0 then revoke_reason else trim(p_reason) end
  where user_id = g.user_id
    and item_id = g.item_id
    and ownership_status = 'active'
  returning * into o;

  if found and o.ownership_status = 'revoked' then
    perform public.collection_force_safe_defaults(g.user_id, g.item_id);
  end if;

  insert into public.audit_log(actor_id, action, target_table, target_id, after_data)
  values (auth.uid(), 'ADMIN_REVOKE_COLLECTION_GRANT', 'collection_grant_events', g.id::text, jsonb_build_object('reason', trim(p_reason)));

  return jsonb_build_object(
    'grant_id', g.id,
    'user_id', g.user_id,
    'item_id', g.item_id,
    'ownership_status', coalesce(o.ownership_status, 'missing')
  );
end;
$$;

revoke all on function public.admin_revoke_collection_grant(uuid, text) from public, anon, authenticated, service_role;
grant execute on function public.admin_revoke_collection_grant(uuid, text) to authenticated;

create or replace function public.admin_revoke_collection_ownership(
  p_user uuid,
  p_item uuid,
  p_reason text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  o public.collection_ownership%rowtype;
begin
  if not public.is_admin('superadmin') then
    raise exception 'FORBIDDEN';
  end if;
  if p_reason is null or length(trim(p_reason)) < 3 then
    raise exception 'REASON_REQUIRED';
  end if;

  update public.collection_ownership
  set ownership_status = 'revoked',
      active_grant_count = 0,
      revoked_at = now(),
      revoked_by = auth.uid(),
      revoke_reason = trim(p_reason)
  where user_id = p_user
    and item_id = p_item
    and ownership_status = 'active'
  returning * into o;

  if not found then
    raise exception 'OWNERSHIP_NOT_FOUND';
  end if;

  perform public.collection_force_safe_defaults(p_user, p_item);

  insert into public.audit_log(actor_id, action, target_table, target_id, after_data)
  values (auth.uid(), 'ADMIN_REVOKE_COLLECTION_OWNERSHIP', 'collection_ownership', o.id::text, jsonb_build_object('reason', trim(p_reason)));

  return to_jsonb(o);
end;
$$;

revoke all on function public.admin_revoke_collection_ownership(uuid, uuid, text) from public, anon, authenticated, service_role;
grant execute on function public.admin_revoke_collection_ownership(uuid, uuid, text) to authenticated;

create or replace function public.collection_list_owned(p_user uuid default auth.uid())
returns table (
  ownership_id uuid,
  ownership_status text,
  active_grant_count integer,
  is_private_legacy boolean,
  acquired_at timestamptz,
  last_granted_at timestamptz,
  item_id uuid,
  slug text,
  name text,
  description text,
  item_type text,
  rarity text,
  is_limited boolean,
  source_kind text,
  preview_object_path text,
  thumbnail_object_path text,
  asset_object_path text,
  visibility text,
  review_status text,
  distribution_status text,
  asset_status text,
  metadata jsonb,
  equipped_slot text
)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_user is null then
    raise exception 'UNAUTHORIZED';
  end if;
  if auth.uid() <> p_user and not public.is_admin() then
    raise exception 'FORBIDDEN';
  end if;

  return query
  select
    o.id,
    o.ownership_status,
    o.active_grant_count,
    o.is_private_legacy,
    o.acquired_at,
    o.last_granted_at,
    i.id,
    i.slug,
    i.name,
    i.description,
    i.item_type,
    i.rarity,
    i.is_limited,
    i.source_kind,
    i.preview_object_path,
    i.thumbnail_object_path,
    i.asset_object_path,
    i.visibility,
    i.review_status,
    i.distribution_status,
    i.asset_status,
    i.metadata,
    case
      when e.frame_item_id = i.id then 'frame'
      when e.background_item_id = i.id then 'background'
      when e.badge_item_id = i.id then 'badge'
      when e.title_item_id = i.id then 'title'
      else null
    end as equipped_slot
  from public.collection_ownership o
  join public.collection_items i on i.id = o.item_id
  left join public.collection_equipment e on e.user_id = o.user_id
  where o.user_id = p_user
  order by o.last_granted_at desc, i.updated_at desc;
end;
$$;

revoke all on function public.collection_list_owned(uuid) from public, anon, authenticated, service_role;
grant execute on function public.collection_list_owned(uuid) to authenticated;

create or replace function public.collection_list_discoverable(
  p_query text default null,
  p_item_type text default null,
  p_rarity text default null,
  p_limit integer default 100,
  p_offset integer default 0
)
returns setof public.collection_items
language sql
stable
security definer
set search_path = ''
as $$
  select i.*
  from public.collection_items i
  where i.visibility = 'public'
    and i.review_status = 'approved'
    and i.asset_status <> 'revoked_display'
    and (p_query is null or trim(p_query) = '' or i.slug ilike '%' || trim(p_query) || '%' or i.name ilike '%' || trim(p_query) || '%')
    and (p_item_type is null or trim(p_item_type) = '' or i.item_type = p_item_type)
    and (p_rarity is null or trim(p_rarity) = '' or i.rarity = p_rarity)
  order by i.updated_at desc, i.created_at desc
  limit greatest(1, least(coalesce(p_limit, 100), 200))
  offset greatest(coalesce(p_offset, 0), 0);
$$;

revoke all on function public.collection_list_discoverable(text, text, text, integer, integer) from public, anon, authenticated, service_role;
grant execute on function public.collection_list_discoverable(text, text, text, integer, integer) to anon, authenticated;

create or replace function public.collection_get_equipment(p_user uuid default auth.uid())
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  row public.collection_equipment%rowtype;
begin
  if p_user is null then
    raise exception 'UNAUTHORIZED';
  end if;
  if auth.uid() <> p_user and not public.is_admin() then
    raise exception 'FORBIDDEN';
  end if;
  select * into row from public.collection_equipment where user_id = p_user;
  if not found then
    return jsonb_build_object(
      'user_id', p_user,
      'frame_item_id', null,
      'background_item_id', null,
      'badge_item_id', null,
      'title_item_id', null
    );
  end if;
  return to_jsonb(row);
end;
$$;

revoke all on function public.collection_get_equipment(uuid) from public, anon, authenticated, service_role;
grant execute on function public.collection_get_equipment(uuid) to authenticated;

create or replace function public.collection_equip_item(p_item uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  i public.collection_items%rowtype;
  row public.collection_equipment%rowtype;
begin
  if uid is null then
    raise exception 'UNAUTHORIZED';
  end if;

  select * into strict i from public.collection_items where id = p_item;

  if i.asset_status <> 'equippable' then
    raise exception 'ITEM_NOT_EQUIPPABLE';
  end if;
  if not public.collection_active_owns_item(uid, p_item) then
    raise exception 'OWNERSHIP_REQUIRED';
  end if;

  insert into public.collection_equipment (user_id)
  values (uid)
  on conflict (user_id) do nothing;

  if i.item_type = 'profile_frame' then
    update public.collection_equipment
    set frame_item_id = p_item,
        updated_at = now()
    where user_id = uid
    returning * into row;
  elsif i.item_type = 'profile_background' then
    update public.collection_equipment
    set background_item_id = p_item,
        updated_at = now()
    where user_id = uid
    returning * into row;
  elsif i.item_type = 'achievement_badge' then
    update public.collection_equipment
    set badge_item_id = p_item,
        updated_at = now()
    where user_id = uid
    returning * into row;
  elsif i.item_type = 'profile_title' then
    update public.collection_equipment
    set title_item_id = p_item,
        updated_at = now()
    where user_id = uid
    returning * into row;
  else
    raise exception 'UNSUPPORTED_ITEM_TYPE';
  end if;

  return to_jsonb(row);
end;
$$;

revoke all on function public.collection_equip_item(uuid) from public, anon, authenticated, service_role;
grant execute on function public.collection_equip_item(uuid) to authenticated;

create or replace function public.collection_unequip_slot(p_slot text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  row public.collection_equipment%rowtype;
begin
  if uid is null then
    raise exception 'UNAUTHORIZED';
  end if;

  insert into public.collection_equipment (user_id)
  values (uid)
  on conflict (user_id) do nothing;

  if p_slot = 'frame' then
    update public.collection_equipment set frame_item_id = null, updated_at = now() where user_id = uid returning * into row;
  elsif p_slot = 'background' then
    update public.collection_equipment set background_item_id = null, updated_at = now() where user_id = uid returning * into row;
  elsif p_slot = 'badge' then
    update public.collection_equipment set badge_item_id = null, updated_at = now() where user_id = uid returning * into row;
  elsif p_slot = 'title' then
    update public.collection_equipment set title_item_id = null, updated_at = now() where user_id = uid returning * into row;
  else
    raise exception 'INVALID_SLOT';
  end if;

  return to_jsonb(row);
end;
$$;

revoke all on function public.collection_unequip_slot(text) from public, anon, authenticated, service_role;
grant execute on function public.collection_unequip_slot(text) to authenticated;

create or replace function public.admin_list_collection_grants(
  p_user uuid default null,
  p_item uuid default null,
  p_limit integer default 200,
  p_offset integer default 0
)
returns table (
  grant_id uuid,
  user_id uuid,
  item_id uuid,
  item_name text,
  item_slug text,
  source_kind text,
  source_ref text,
  actor_id uuid,
  reason text,
  granted_at timestamptz,
  revoked_at timestamptz,
  revoke_reason text
)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN';
  end if;

  return query
  select
    g.id,
    g.user_id,
    g.item_id,
    i.name,
    i.slug,
    g.source_kind,
    g.source_ref,
    g.actor_id,
    g.reason,
    g.granted_at,
    r.revoked_at,
    r.reason
  from public.collection_grant_events g
  join public.collection_items i on i.id = g.item_id
  left join public.collection_grant_revocations r on r.grant_event_id = g.id
  where (p_user is null or g.user_id = p_user)
    and (p_item is null or g.item_id = p_item)
  order by g.granted_at desc
  limit greatest(1, least(coalesce(p_limit, 200), 500))
  offset greatest(coalesce(p_offset, 0), 0);
end;
$$;

revoke all on function public.admin_list_collection_grants(uuid, uuid, integer, integer) from public, anon, authenticated, service_role;
grant execute on function public.admin_list_collection_grants(uuid, uuid, integer, integer) to authenticated;

insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
values (
  'collection-assets',
  'collection-assets',
  false,
  5242880,
  array['image/png', 'image/webp', 'image/jpeg']
)
on conflict (id) do nothing;

drop policy if exists collection_assets_public_select on storage.objects;
create policy collection_assets_public_select on storage.objects
  for select
  using (
    bucket_id = 'collection-assets'
    and (storage.foldername(name))[1] in ('published', 'thumbs', 'previews')
    and name !~ '\\.\\.'
  );

drop policy if exists collection_assets_admin_insert on storage.objects;
create policy collection_assets_admin_insert on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'collection-assets'
    and public.is_admin('superadmin')
    and (storage.foldername(name))[1] in ('draft', 'published', 'thumbs', 'previews', 'legacy')
    and name !~ '\\.\\.'
  );

drop policy if exists collection_assets_admin_update on storage.objects;
create policy collection_assets_admin_update on storage.objects
  for update to authenticated
  using (
    bucket_id = 'collection-assets'
    and public.is_admin('superadmin')
    and name !~ '\\.\\.'
  )
  with check (
    bucket_id = 'collection-assets'
    and public.is_admin('superadmin')
    and name !~ '\\.\\.'
  );

drop policy if exists collection_assets_admin_delete on storage.objects;
create policy collection_assets_admin_delete on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'collection-assets'
    and public.is_admin('superadmin')
    and name !~ '\\.\\.'
  );

create or replace function public.collection_client_flags()
returns jsonb
language plpgsql
stable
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
      'qualified_reads_enabled', false
    );
  end if;
  return jsonb_build_object(
    'collection_enabled', s.collection_enabled,
    'profile_collection_picker_enabled', s.profile_collection_picker_enabled,
    'qualified_reads_enabled', s.qualified_reads_enabled
  );
end;
$$;

revoke all on function public.collection_client_flags() from public, anon, authenticated, service_role;
grant execute on function public.collection_client_flags() to anon, authenticated;

create or replace function public.collection_get_public_equipment(p_user uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  row public.collection_equipment%rowtype;
  frame public.collection_items%rowtype;
  background public.collection_items%rowtype;
begin
  if p_user is null then
    raise exception 'USER_REQUIRED';
  end if;
  select * into row from public.collection_equipment where user_id = p_user;
  if not found then
    return jsonb_build_object(
      'user_id', p_user,
      'frame_item_id', null,
      'background_item_id', null,
      'frame_preview_path', null,
      'background_preview_path', null
    );
  end if;
  if row.frame_item_id is not null then
    select * into frame from public.collection_items where id = row.frame_item_id;
    if found and (frame.asset_status <> 'equippable' or not public.collection_active_owns_item(p_user, frame.id)) then
      row.frame_item_id := null;
    end if;
  end if;
  if row.background_item_id is not null then
    select * into background from public.collection_items where id = row.background_item_id;
    if found and (background.asset_status <> 'equippable' or not public.collection_active_owns_item(p_user, background.id)) then
      row.background_item_id := null;
    end if;
  end if;
  return jsonb_build_object(
    'user_id', p_user,
    'frame_item_id', row.frame_item_id,
    'background_item_id', row.background_item_id,
    'frame_preview_path', coalesce(frame.preview_object_path, frame.asset_object_path),
    'background_preview_path', coalesce(background.preview_object_path, background.asset_object_path)
  );
end;
$$;

revoke all on function public.collection_get_public_equipment(uuid) from public, anon, authenticated, service_role;
grant execute on function public.collection_get_public_equipment(uuid) to anon, authenticated;

commit;
