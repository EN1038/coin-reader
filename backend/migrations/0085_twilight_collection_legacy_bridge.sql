begin;

-- Private Legacy Collection bridge.
-- Idempotent. Does not delete legacy files/columns or change financial RPCs.

create or replace function public.collection_stable_uuid(p_seed text)
returns uuid
language sql
immutable
as $$
  select (
    substr(md5(p_seed), 1, 8) || '-' ||
    substr(md5(p_seed), 9, 4) || '-' ||
    '4' || substr(md5(p_seed), 14, 3) || '-' ||
    'a' || substr(md5(p_seed), 18, 3) || '-' ||
    substr(md5(p_seed), 21, 12)
  )::uuid;
$$;

insert into public.collection_items (
  id, slug, name, description, item_type, rarity, is_limited, source_kind,
  visibility, review_status, distribution_status, asset_status, created_at, updated_at
)
values
  (public.collection_stable_uuid('legacy-frame-bronze'), 'legacy-frame-bronze', 'กรอบ Bronze เดิม', 'กรอบจากระบบเดิม เก็บเป็น Private Legacy Collection', 'profile_frame', 'uncommon', false, 'legacy', 'private_legacy', 'approved', 'ended', 'equippable', now(), now()),
  (public.collection_stable_uuid('legacy-frame-silver'), 'legacy-frame-silver', 'กรอบ Silver เดิม', 'กรอบจากระบบเดิม เก็บเป็น Private Legacy Collection', 'profile_frame', 'rare', false, 'legacy', 'private_legacy', 'approved', 'ended', 'equippable', now(), now()),
  (public.collection_stable_uuid('legacy-frame-gold'), 'legacy-frame-gold', 'กรอบ Gold เดิม', 'กรอบจากระบบเดิม เก็บเป็น Private Legacy Collection', 'profile_frame', 'epic', true, 'legacy', 'private_legacy', 'approved', 'ended', 'equippable', now(), now()),
  (public.collection_stable_uuid('legacy-frame-platinum'), 'legacy-frame-platinum', 'กรอบ Platinum เดิม', 'กรอบจากระบบเดิม เก็บเป็น Private Legacy Collection', 'profile_frame', 'legendary', true, 'legacy', 'private_legacy', 'approved', 'ended', 'equippable', now(), now())
on conflict (slug) do update
set description = excluded.description,
    visibility = 'private_legacy',
    source_kind = 'legacy',
    distribution_status = 'ended',
    updated_at = now();

create or replace function public.collection_grant_legacy_frame(p_user uuid, p_rank text, p_source_ref text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  item_id uuid;
  grant_key uuid;
  inserted integer;
begin
  if p_rank not in ('bronze', 'silver', 'gold', 'platinum') then
    return false;
  end if;
  item_id := public.collection_stable_uuid('legacy-frame-' || p_rank);
  grant_key := public.collection_stable_uuid('legacy-grant:' || p_source_ref || ':' || p_user::text || ':' || item_id::text);

  insert into public.collection_grant_events (
    user_id, item_id, source_kind, source_ref, idempotency_key, reason, payload
  ) values (
    p_user,
    item_id,
    'legacy_migrate',
    p_source_ref,
    grant_key,
    'bridge existing cosmetic entitlement',
    jsonb_build_object('private_legacy', true, 'rank', p_rank)
  )
  on conflict (idempotency_key) do nothing;
  get diagnostics inserted = row_count;
  if inserted = 0 then
    return false;
  end if;

  update public.collection_ownership
  set active_grant_count = active_grant_count + 1,
      last_granted_at = now(),
      is_private_legacy = true
  where user_id = p_user
    and item_id = item_id
    and ownership_status = 'active';
  if not found then
    insert into public.collection_ownership (
      user_id, item_id, ownership_status, active_grant_count, is_private_legacy, acquired_at, last_granted_at
    ) values (
      p_user, item_id, 'active', 1, true, now(), now()
    );
  end if;
  return true;
end;
$$;

create or replace function public.collection_bridge_legacy_frames()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  has_profile_frame boolean := false;
  granted integer := 0;
  skipped integer := 0;
  r record;
begin
  if auth.uid() is not null and not public.is_admin('superadmin') then
    raise exception 'FORBIDDEN';
  end if;

  select exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'profiles'
      and column_name = 'profile_frame'
  ) into has_profile_frame;

  for r in
    select p.id as user_id, coalesce(nullif(p.comment_frame, ''), 'none') as rank
    from public.profiles p
  loop
    if public.collection_grant_legacy_frame(r.user_id, r.rank, 'comment_frame') then
      granted := granted + 1;
    else
      skipped := skipped + 1;
    end if;
  end loop;

  if has_profile_frame then
    for r in
      execute $q$
        select p.id as user_id,
               coalesce(nullif(p.profile_frame, ''), 'none') as rank,
               coalesce(nullif(p.comment_frame, ''), 'none') as comment_rank
        from public.profiles p
      $q$
    loop
      if r.rank is distinct from r.comment_rank then
        if public.collection_grant_legacy_frame(r.user_id, r.rank, 'profile_frame') then
          granted := granted + 1;
        else
          skipped := skipped + 1;
        end if;
      end if;
    end loop;
  end if;

  return jsonb_build_object(
    'granted', granted,
    'skipped', skipped,
    'profile_frame_column', has_profile_frame
  );
end;
$$;

revoke all on function public.collection_grant_legacy_frame(uuid, text, text) from public, anon, authenticated, service_role;
revoke all on function public.collection_bridge_legacy_frames() from public, anon, authenticated, service_role;
grant execute on function public.collection_bridge_legacy_frames() to authenticated;

do $$
declare
  result jsonb;
begin
  if not public.is_admin('superadmin') then
    -- migration apply runs as owner; still record result
    null;
  end if;
  result := public.collection_bridge_legacy_frames();
  insert into public.audit_log(actor_id, action, target_table, target_id, after_data)
  values (null, 'COLLECTION_LEGACY_BRIDGE', 'collection_items', 'legacy-templates', result);
end $$;

commit;
