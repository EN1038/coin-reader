-- ถอนเงิน: ต้องยืนยันรหัสทางอีเมล (OTP) ภายใน 15 นาทีก่อนเรียก request_payout
-- เช็กที่ฐานข้อมูล ไม่ใช่แค่หน้าเว็บ: Supabase ใส่ claim `amr` ใน access token เมื่อยืนยัน OTP
-- ตัวเดิมเปลี่ยนชื่อเป็น request_payout_core และไม่ให้ authenticated เรียกตรง
-- ไม่มี begin/commit (ตามกติกา supabase/db-migrate.mjs)

alter function public.request_payout(numeric, uuid, uuid) rename to request_payout_core;

revoke all on function public.request_payout_core(numeric, uuid, uuid) from public, anon, authenticated, service_role;

create or replace function public.request_payout(p_amount numeric, p_bank_document uuid, p_request uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_fresh_otp boolean;
begin
  if auth.uid() is null then raise exception 'LOGIN_REQUIRED'; end if;

  select exists (
    select 1
    from jsonb_array_elements(coalesce(auth.jwt() -> 'amr', '[]'::jsonb)) as m(entry)
    where m.entry ->> 'method' in ('otp', 'magiclink')
      and (m.entry ->> 'timestamp')::bigint >= extract(epoch from now())::bigint - 900
  ) into v_fresh_otp;

  if not coalesce(v_fresh_otp, false) then
    raise exception 'REAUTH_REQUIRED';
  end if;

  return public.request_payout_core(p_amount, p_bank_document, p_request);
end;
$$;

revoke all on function public.request_payout(numeric, uuid, uuid) from public, anon, service_role;
grant execute on function public.request_payout(numeric, uuid, uuid) to authenticated;
