-- Admin: suspend / ban / restore reader profiles (+ kick all devices)

create or replace function public.admin_set_profile_status(
  p_user uuid,
  p_status text,
  p_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  st text := trim(coalesce(p_status, ''));
  note text := nullif(trim(coalesce(p_note, '')), '');
  target public.profiles;
  kicked integer := 0;
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN';
  end if;
  if p_user is null then
    raise exception 'NOT_FOUND';
  end if;
  if st not in ('active', 'suspended', 'closed') then
    raise exception 'INVALID_STATUS';
  end if;
  if p_user = auth.uid() then
    raise exception 'CANNOT_MODERATE_SELF';
  end if;
  -- Only superadmin may change another admin
  if public.is_admin() and exists (
    select 1 from public.app_admins a where a.user_id = p_user
  ) and not public.is_admin('superadmin') then
    raise exception 'FORBIDDEN';
  end if;
  if st in ('suspended', 'closed') and (note is null or length(note) < 3) then
    raise exception 'INVALID_REASON';
  end if;

  select * into target from public.profiles where id = p_user for update;
  if not found then
    raise exception 'NOT_FOUND';
  end if;

  update public.profiles
  set status = st
  where id = p_user
  returning * into target;

  if st in ('suspended', 'closed') and to_regclass('public.user_devices') is not null then
    update public.user_devices
    set revoked_at = now()
    where user_id = p_user
      and revoked_at is null;
    get diagnostics kicked = row_count;
  end if;

  insert into public.audit_log(actor_id, action, target_table, target_id, after_data)
  values (
    auth.uid(),
    'ADMIN_PROFILE_STATUS',
    'profiles',
    p_user::text,
    jsonb_build_object(
      'status', st,
      'note', note,
      'devices_revoked', kicked
    )
  );

  return jsonb_build_object(
    'user_id', target.id,
    'status', target.status,
    'devices_revoked', kicked
  );
end;
$$;

revoke all on function public.admin_set_profile_status(uuid, text, text)
  from public, anon, authenticated, service_role;
grant execute on function public.admin_set_profile_status(uuid, text, text) to authenticated;


-- Internal helpers are called by trusted SECURITY DEFINER functions/triggers.
revoke execute on function public.collection_force_safe_defaults(uuid,uuid) from public,anon,authenticated;
grant execute on function public.collection_force_safe_defaults(uuid,uuid) to service_role;
revoke execute on function public.collection_enqueue_user_evaluate(uuid,text,boolean) from public,anon,authenticated;
grant execute on function public.collection_enqueue_user_evaluate(uuid,text,boolean) to service_role;
revoke execute on function public.collection_achievement_metric(uuid,public.achievement_defs) from public,anon,authenticated;
grant execute on function public.collection_achievement_metric(uuid,public.achievement_defs) to service_role;
revoke execute on function public.creator_reward_metric(uuid,public.creator_reward_defs) from public,anon,authenticated;
grant execute on function public.creator_reward_metric(uuid,public.creator_reward_defs) to service_role;
