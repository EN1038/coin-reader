-- Concurrent login devices: max 5 per account (Meb-style anti account-share).
begin;

create table if not exists public.user_devices (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  device_key text not null check (length(device_key) between 8 and 128),
  label text not null default 'Browser' check (length(label) between 1 and 120),
  platform text not null default 'Unknown' check (length(platform) between 1 and 80),
  user_agent text check (user_agent is null or length(user_agent) <= 512),
  last_seen_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  revoked_at timestamptz,
  unique (user_id, device_key)
);

create index if not exists user_devices_active_idx
  on public.user_devices (user_id, last_seen_at desc)
  where revoked_at is null;

alter table public.user_devices enable row level security;

drop policy if exists user_devices_select_own on public.user_devices;
create policy user_devices_select_own on public.user_devices
  for select to authenticated
  using (user_id = auth.uid());

-- Mutations go through security definer RPCs only
revoke all on table public.user_devices from anon, authenticated;
grant select on table public.user_devices to authenticated;
grant all on table public.user_devices to service_role;

create or replace function public.max_user_devices()
returns integer
language sql
immutable
as $$ select 5 $$;

create or replace function public.register_user_device(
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
  active_count integer;
  row_id uuid;
  v_label text := left(trim(coalesce(nullif(p_label, ''), 'Browser')), 120);
  v_platform text := left(trim(coalesce(nullif(p_platform, ''), 'Unknown')), 80);
  ua text := left(nullif(trim(p_user_agent), ''), 512);
  key text := left(trim(coalesce(p_device_key, '')), 128);
begin
  if uid is null then
    raise exception 'LOGIN_REQUIRED';
  end if;
  if key is null or length(key) < 8 then
    raise exception 'INVALID_DEVICE_KEY';
  end if;

  -- Existing active device: refresh metadata
  update public.user_devices d
  set
    label = v_label,
    platform = v_platform,
    user_agent = coalesce(ua, d.user_agent),
    last_seen_at = now()
  where d.user_id = uid
    and d.device_key = key
    and d.revoked_at is null
  returning d.id into row_id;

  if row_id is not null then
    return jsonb_build_object(
      'id', row_id,
      'device_key', key,
      'reused', true,
      'limit', public.max_user_devices()
    );
  end if;

  select count(*)::integer into active_count
  from public.user_devices d
  where d.user_id = uid and d.revoked_at is null;

  if active_count >= public.max_user_devices() then
    raise exception 'DEVICE_LIMIT';
  end if;

  -- Re-activate previously revoked row for this key, or insert new
  update public.user_devices d
  set
    label = v_label,
    platform = v_platform,
    user_agent = coalesce(ua, d.user_agent),
    last_seen_at = now(),
    revoked_at = null
  where d.user_id = uid
    and d.device_key = key
  returning d.id into row_id;

  if row_id is null then
    insert into public.user_devices (user_id, device_key, label, platform, user_agent)
    values (uid, key, v_label, v_platform, ua)
    returning id into row_id;
  end if;

  return jsonb_build_object(
    'id', row_id,
    'device_key', key,
    'reused', false,
    'limit', public.max_user_devices()
  );
end;
$$;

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
    -- Session exists but device never registered (legacy) — try register
    return public.register_user_device(key, 'Browser', 'Unknown', null);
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

create or replace function public.list_my_devices()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null then
    raise exception 'LOGIN_REQUIRED';
  end if;

  return coalesce((
    select jsonb_agg(
      jsonb_build_object(
        'id', d.id,
        'device_key', d.device_key,
        'label', d.label,
        'platform', d.platform,
        'last_seen_at', d.last_seen_at,
        'created_at', d.created_at
      )
      order by d.last_seen_at desc
    )
    from public.user_devices d
    where d.user_id = uid and d.revoked_at is null
  ), '[]'::jsonb);
end;
$$;

create or replace function public.revoke_user_device(p_device_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  n integer;
begin
  if uid is null then
    raise exception 'LOGIN_REQUIRED';
  end if;
  if p_device_id is null then
    raise exception 'NOT_FOUND';
  end if;

  update public.user_devices
  set revoked_at = now()
  where id = p_device_id
    and user_id = uid
    and revoked_at is null;

  get diagnostics n = row_count;
  if n = 0 then
    raise exception 'NOT_FOUND';
  end if;

  return jsonb_build_object('revoked', true, 'id', p_device_id);
end;
$$;

create or replace function public.revoke_other_user_devices(p_keep_device_key text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  key text := left(trim(coalesce(p_keep_device_key, '')), 128);
  n integer;
begin
  if uid is null then
    raise exception 'LOGIN_REQUIRED';
  end if;
  if key is null or length(key) < 8 then
    raise exception 'INVALID_DEVICE_KEY';
  end if;

  update public.user_devices
  set revoked_at = now()
  where user_id = uid
    and revoked_at is null
    and device_key <> key;

  get diagnostics n = row_count;
  return jsonb_build_object('revoked_count', n);
end;
$$;

create or replace function public.revoke_current_user_device(p_device_key text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  key text := left(trim(coalesce(p_device_key, '')), 128);
begin
  if uid is null then
    return jsonb_build_object('revoked', false);
  end if;
  if key is null or length(key) < 8 then
    return jsonb_build_object('revoked', false);
  end if;

  update public.user_devices
  set revoked_at = now()
  where user_id = uid
    and device_key = key
    and revoked_at is null;

  return jsonb_build_object('revoked', true);
end;
$$;

revoke all on function public.max_user_devices() from public;
grant execute on function public.max_user_devices() to anon, authenticated, service_role;

revoke all on function public.register_user_device(text, text, text, text) from public;
grant execute on function public.register_user_device(text, text, text, text) to authenticated, service_role;

revoke all on function public.touch_user_device(text) from public;
grant execute on function public.touch_user_device(text) to authenticated, service_role;

revoke all on function public.list_my_devices() from public;
grant execute on function public.list_my_devices() to authenticated, service_role;

revoke all on function public.revoke_user_device(uuid) from public;
grant execute on function public.revoke_user_device(uuid) to authenticated, service_role;

revoke all on function public.revoke_other_user_devices(text) from public;
grant execute on function public.revoke_other_user_devices(text) to authenticated, service_role;

revoke all on function public.revoke_current_user_device(text) from public;
grant execute on function public.revoke_current_user_device(text) to authenticated, service_role;

commit;
