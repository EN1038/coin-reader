-- นโยบายอุปกรณ์ (แบบ MEB):
--  • เข้าได้สูงสุด 5 เครื่อง · เครื่องที่ 6 เข้าไม่ได้ (ไม่มีการเลือกเครื่องเพื่อแทนที่อีก)
--  • ลบอุปกรณ์ทีละเครื่องไม่ได้ — ใช้ "รีเซ็ต" (ออกจากทุกเครื่องอื่น) เท่านั้น
--  • รีเซ็ตได้ 1 ครั้งทุก 90 วัน และต้องทำจากเครื่องที่อยู่ในรายการ 5 เครื่องนี้
--  • ถ้าไม่มีทั้ง 5 เครื่องแล้ว ให้ติดต่อแอดมินเพื่อยืนยันตัวตน (นอกระบบ)

create table if not exists public.user_device_resets (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  reset_at timestamptz not null default now()
);

alter table public.user_device_resets enable row level security;
revoke all on table public.user_device_resets from anon, authenticated;
grant all on table public.user_device_resets to service_role;

create or replace function public.device_reset_cooldown_days()
returns integer
language sql
immutable
as $$ select 90 $$;

create or replace function public.my_device_reset_status()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  last_at timestamptz;
  avail timestamptz;
begin
  if uid is null then
    raise exception 'LOGIN_REQUIRED';
  end if;

  select r.reset_at into last_at
  from public.user_device_resets r
  where r.user_id = uid;

  avail := case
    when last_at is null then null
    else last_at + make_interval(days => public.device_reset_cooldown_days())
  end;

  if avail is null or avail <= now() then
    return jsonb_build_object('can_reset', true, 'reset_available_at', null);
  end if;
  return jsonb_build_object('can_reset', false, 'reset_available_at', avail);
end;
$$;

-- รีเซ็ต = ออกจากทุกเครื่องอื่น (ต้องทำจากเครื่องที่ลงทะเบียนอยู่ และยังไม่ถึงกำหนด 90 วัน)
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
  st jsonb;
begin
  if uid is null then
    raise exception 'LOGIN_REQUIRED';
  end if;
  if key is null or length(key) < 8 then
    raise exception 'INVALID_DEVICE_KEY';
  end if;

  -- ล็อกแถวโปรไฟล์กันการรีเซ็ตซ้ำพร้อมกัน
  perform 1 from public.profiles p where p.id = uid for update;

  if not exists (
    select 1 from public.user_devices d
    where d.user_id = uid and d.device_key = key and d.revoked_at is null
  ) then
    raise exception 'NOT_ON_DEVICE';
  end if;

  st := public.my_device_reset_status();
  if not coalesce((st ->> 'can_reset')::boolean, false) then
    raise exception 'DEVICE_RESET_COOLDOWN';
  end if;

  insert into public.user_device_resets (user_id, reset_at)
  values (uid, now())
  on conflict (user_id) do update set reset_at = excluded.reset_at;

  update public.user_devices
  set revoked_at = now()
  where user_id = uid
    and revoked_at is null
    and device_key <> key;

  get diagnostics n = row_count;
  return jsonb_build_object(
    'revoked_count', n,
    'reset_available_at', public.my_device_reset_status() -> 'reset_available_at'
  );
end;
$$;

-- ลบทีละเครื่อง: ปิดแล้ว (ใช้รีเซ็ตแทน)
create or replace function public.revoke_user_device(p_device_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  raise exception 'DEVICE_RESET_REQUIRED';
end;
$$;

-- เครื่องที่ 6 แทนที่เครื่องเดิมไม่ได้อีก: ปิดแล้ว (ต้องรีเซ็ตก่อน)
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
begin
  raise exception 'DEVICE_RESET_REQUIRED';
end;
$$;

revoke all on function public.device_reset_cooldown_days() from public;
grant execute on function public.device_reset_cooldown_days() to anon, authenticated, service_role;

revoke all on function public.my_device_reset_status() from public;
grant execute on function public.my_device_reset_status() to authenticated, service_role;
