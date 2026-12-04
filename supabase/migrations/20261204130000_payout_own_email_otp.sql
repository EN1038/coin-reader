-- ถอนเงิน: รหัส OTP สร้าง/ตรวจ/ส่งเมลโดยระบบเราเอง (ไม่ใช้ Supabase Auth OTP อีกต่อไป)
-- - รหัสเก็บเป็น hash, ใช้ได้ 10 นาที, ขอใหม่ได้ทุก 60 วินาที, ผิดเกิน 5 ครั้งต้องขอใหม่
-- - เมื่อรหัสถูกต้อง ได้สิทธิ์ถอน 1 ครั้งภายใน 15 นาที (ใช้แล้วหมดทันที)
-- - request_payout ตรวจสิทธิ์จากตาราง ไม่ดู claim `amr` ของ Supabase อีก
-- ไม่มี begin/commit (ตามกติกา supabase/db-migrate.mjs)

create table if not exists public.payout_otp_requests (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  code_hash text not null,
  attempts integer not null default 0 check (attempts >= 0),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);

create table if not exists public.payout_otp_grants (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  granted_at timestamptz not null default now()
);

alter table public.payout_otp_requests enable row level security;
alter table public.payout_otp_grants enable row level security;
revoke all on public.payout_otp_requests from public, anon, authenticated, service_role;
revoke all on public.payout_otp_grants from public, anon, authenticated, service_role;

-- สร้างรหัสใหม่ (service_role) · คืนอีเมลของบัญชีให้ API ส่งเมล
create or replace function public.payout_otp_create(p_user uuid, p_code_hash text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  mail text;
  prev public.payout_otp_requests;
begin
  select u.email into mail from auth.users u where u.id = p_user;
  if mail is null or public.is_placeholder_email(mail) then raise exception 'NO_EMAIL'; end if;

  select * into prev from public.payout_otp_requests where user_id = p_user;
  if found and prev.created_at > now() - interval '60 seconds' then raise exception 'TOO_FREQUENT'; end if;

  insert into public.payout_otp_requests (user_id, code_hash, attempts, created_at, expires_at)
  values (p_user, p_code_hash, 0, now(), now() + interval '10 minutes')
  on conflict (user_id) do update set
    code_hash = excluded.code_hash,
    attempts = 0,
    created_at = now(),
    expires_at = excluded.expires_at;

  return mail;
end;
$$;

revoke all on function public.payout_otp_create(uuid, text) from public, anon, authenticated;
grant execute on function public.payout_otp_create(uuid, text) to service_role;

-- ตรวจรหัส (service_role) · ถูก → ให้สิทธิ์ถอน 15 นาที · ผิด → นับครั้ง เกิน 5 ลบทิ้ง
create or replace function public.payout_otp_verify(p_user uuid, p_code_hash text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.payout_otp_requests;
begin
  select * into r from public.payout_otp_requests where user_id = p_user for update;
  if not found or r.expires_at < now() then
    delete from public.payout_otp_requests where user_id = p_user;
    raise exception 'CODE_INVALID';
  end if;

  if r.code_hash <> p_code_hash then
    if r.attempts + 1 >= 5 then
      delete from public.payout_otp_requests where user_id = p_user;
    else
      update public.payout_otp_requests set attempts = attempts + 1 where user_id = p_user;
    end if;
    raise exception 'CODE_INVALID';
  end if;

  delete from public.payout_otp_requests where user_id = p_user;
  insert into public.payout_otp_grants (user_id, granted_at)
  values (p_user, now())
  on conflict (user_id) do update set granted_at = excluded.granted_at;
end;
$$;

revoke all on function public.payout_otp_verify(uuid, text) from public, anon, authenticated;
grant execute on function public.payout_otp_verify(uuid, text) to service_role;

-- request_payout: ต้องมีสิทธิ์จาก payout_otp_verify ภายใน 15 นาที (ใช้ครั้งเดียว) + กฎคริปโต 3,000 D
create or replace function public.request_payout(p_amount numeric, p_bank_document uuid, p_request uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_method text;
begin
  if auth.uid() is null then raise exception 'LOGIN_REQUIRED'; end if;

  delete from public.payout_otp_grants g
  where g.user_id = auth.uid()
    and g.granted_at >= now() - interval '15 minutes';
  if not found then raise exception 'REAUTH_REQUIRED'; end if;

  select pp.method into v_method
  from public.author_payout_profiles pp
  join public.authors a on a.id = pp.author_id
  where a.user_id = auth.uid();

  if v_method = 'crypto' and (p_amount is null or p_amount < 3000) then
    raise exception 'PAYOUT_UNAVAILABLE';
  end if;

  return public.request_payout_core(p_amount, p_bank_document, p_request);
end;
$$;

revoke all on function public.request_payout(numeric, uuid, uuid) from public, anon, service_role;
grant execute on function public.request_payout(numeric, uuid, uuid) to authenticated;
