-- 0112: Atomic device swap (revoke chosen device + register this browser)
-- + soft touch when unregistered at limit (no P0001 DEVICE_LIMIT noise on session restore)

create or replace function public.replace_user_device_slot(
  p_revoke_device_id uuid,
  p_device_key text,
  p_label text default 'Browser',
  p_platform text default 'Unknown',
  p_user_agent text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  n integer;
  reg jsonb;
begin
  if uid is null then
    raise exception 'LOGIN_REQUIRED';
  end if;
  if p_revoke_device_id is null then
    raise exception 'NOT_FOUND';
  end if;

  update public.user_devices
  set revoked_at = now()
  where id = p_revoke_device_id
    and user_id = uid
    and revoked_at is null;

  get diagnostics n = row_count;
  if n = 0 then
    raise exception 'NOT_FOUND';
  end if;

  -- Same transaction: free a slot then register this device
  reg := public.register_user_device(p_device_key, p_label, p_platform, p_user_agent);
  return jsonb_build_object(
    'revoked_id', p_revoke_device_id,
    'registered', reg
  );
end;
$$;

revoke all on function public.replace_user_device_slot(uuid, text, text, text, text)
  from public, anon, authenticated, service_role;
grant execute on function public.replace_user_device_slot(uuid, text, text, text, text)
  to authenticated, service_role;

-- touch: valid registered devices only update last_seen.
-- Unregistered + at limit → return ok:false (do NOT raise DEVICE_LIMIT).
create or replace function public.touch_user_device(p_device_key text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  key text := left(trim(coalesce(p_device_key, '')), 128);
  row_id uuid;
  revoked boolean;
begin
  if uid is null then
    raise exception 'LOGIN_REQUIRED';
  end if;
  if key is null or length(key) < 8 then
    raise exception 'INVALID_DEVICE_KEY';
  end if;

  select d.id, (d.revoked_at is not null)
  into row_id, revoked
  from public.user_devices d
  where d.user_id = uid and d.device_key = key;

  if row_id is null then
    begin
      return public.register_user_device(key, 'Browser', 'Unknown', null);
    exception
      when others then
        if SQLERRM like '%DEVICE_LIMIT%' then
          return jsonb_build_object('ok', false, 'reason', 'DEVICE_LIMIT');
        end if;
        raise;
    end;
  end if;

  if revoked then
    raise exception 'DEVICE_REVOKED';
  end if;

  update public.user_devices
  set last_seen_at = now()
  where id = row_id;

  return jsonb_build_object('id', row_id, 'ok', true);
end;
$$;
