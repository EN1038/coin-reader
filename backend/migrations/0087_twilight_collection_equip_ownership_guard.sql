-- Phase 1 final: prevent concurrent equip from re-attaching a just-revoked item.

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

  -- Lock ownership row so concurrent revoke cannot interleave after the check.
  perform 1
  from public.collection_ownership o
  where o.user_id = uid
    and o.item_id = p_item
    and o.ownership_status = 'active'
  for update;
  if not found then
    raise exception 'OWNERSHIP_REQUIRED';
  end if;

  if not public.collection_active_owns_item(uid, p_item) then
    raise exception 'OWNERSHIP_REQUIRED';
  end if;

  insert into public.collection_equipment (user_id)
  values (uid)
  on conflict (user_id) do nothing;

  if i.item_type = 'profile_frame' then
    update public.collection_equipment eq
    set frame_item_id = p_item,
        updated_at = now()
    where eq.user_id = uid
      and public.collection_active_owns_item(uid, p_item)
    returning * into row;
  elsif i.item_type = 'profile_background' then
    update public.collection_equipment eq
    set background_item_id = p_item,
        updated_at = now()
    where eq.user_id = uid
      and public.collection_active_owns_item(uid, p_item)
    returning * into row;
  elsif i.item_type = 'achievement_badge' then
    update public.collection_equipment eq
    set badge_item_id = p_item,
        updated_at = now()
    where eq.user_id = uid
      and public.collection_active_owns_item(uid, p_item)
    returning * into row;
  elsif i.item_type = 'profile_title' then
    update public.collection_equipment eq
    set title_item_id = p_item,
        updated_at = now()
    where eq.user_id = uid
      and public.collection_active_owns_item(uid, p_item)
    returning * into row;
  else
    raise exception 'UNSUPPORTED_ITEM_TYPE';
  end if;

  if not found then
    raise exception 'OWNERSHIP_REQUIRED';
  end if;

  return to_jsonb(row);
end;
$$;

revoke all on function public.collection_equip_item(uuid) from public, anon, authenticated, service_role;
grant execute on function public.collection_equip_item(uuid) to authenticated;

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

  select * into o
  from public.collection_ownership
  where user_id = p_user
    and item_id = p_item
    and ownership_status = 'active'
  for update;

  if not found then
    raise exception 'OWNERSHIP_NOT_FOUND';
  end if;

  update public.collection_ownership
  set ownership_status = 'revoked',
      active_grant_count = 0,
      revoked_at = now(),
      revoked_by = auth.uid(),
      revoke_reason = trim(p_reason)
  where id = o.id
  returning * into o;

  perform public.collection_force_safe_defaults(p_user, p_item);

  insert into public.audit_log(actor_id, action, target_table, target_id, after_data)
  values (auth.uid(), 'ADMIN_REVOKE_COLLECTION_OWNERSHIP', 'collection_ownership', o.id::text, jsonb_build_object('reason', trim(p_reason)));

  return to_jsonb(o);
end;
$$;

revoke all on function public.admin_revoke_collection_ownership(uuid, uuid, text) from public, anon, authenticated, service_role;
grant execute on function public.admin_revoke_collection_ownership(uuid, uuid, text) to authenticated;

create or replace function public.collection_equipment_ownership_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.frame_item_id is not null
     and not public.collection_active_owns_item(new.user_id, new.frame_item_id) then
    new.frame_item_id := null;
  end if;
  if new.background_item_id is not null
     and not public.collection_active_owns_item(new.user_id, new.background_item_id) then
    new.background_item_id := null;
  end if;
  if new.badge_item_id is not null
     and not public.collection_active_owns_item(new.user_id, new.badge_item_id) then
    new.badge_item_id := null;
  end if;
  if new.title_item_id is not null
     and not public.collection_active_owns_item(new.user_id, new.title_item_id) then
    new.title_item_id := null;
  end if;
  return new;
end;
$$;

drop trigger if exists collection_equipment_ownership_guard on public.collection_equipment;
create trigger collection_equipment_ownership_guard
before insert or update on public.collection_equipment
for each row
execute function public.collection_equipment_ownership_guard();
