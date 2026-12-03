-- เติมตามจำนวนที่ผู้ใช้กรอกเอง (PromptPay ผ่าน Omise)
-- อัตรา: 1 บาท = 1 Gold (เท่ากับแพ็กฐาน) · ไม่มีโบนัสแพ็ก · ยอดนับเข้าหลอดโบนัสเติมเหมือนแพ็กปกติ
-- ใช้แพ็กตัวแทนที่ active=false เพื่อให้ gateway_payments.pack_id (NOT NULL) และ omise_complete_topup ทำงานเดิมได้
-- ไม่มี begin/commit (ตามกติกา supabase/db-migrate.mjs)

insert into public.coin_packs (id, name, coins, amount_thb, active, is_example_data)
values ('00000000-0000-4000-8000-00000000c0c1', 'เติมตามจำนวน', 1, 1, false, false)
on conflict (id) do nothing;

create or replace function public.omise_prepare_custom_topup(
  p_amount_thb integer,
  p_client_request_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  custom_pack_id constant uuid := '00000000-0000-4000-8000-00000000c0c1';
  pay public.gateway_payments%rowtype;
begin
  if uid is null then
    raise exception 'LOGIN_REQUIRED';
  end if;
  if p_amount_thb is null or p_client_request_id is null then
    raise exception 'INVALID_INPUT';
  end if;
  -- ขั้นต่ำ 20 บาท (ขั้นต่ำของ PromptPay ผ่าน Omise) · สูงสุด 10,000 บาทต่อรายการ
  if p_amount_thb < 20 or p_amount_thb > 10000 then
    raise exception 'INVALID_AMOUNT';
  end if;

  perform 1 from public.profiles where id = uid and status = 'active' for update;
  if not found then
    raise exception 'ACCOUNT_UNAVAILABLE';
  end if;

  select * into pay
  from public.gateway_payments
  where user_id = uid and client_request_id = p_client_request_id;
  if found then
    if pay.pack_id <> custom_pack_id or pay.amount_thb <> p_amount_thb then
      raise exception 'IDEMPOTENCY_CONFLICT';
    end if;
    return jsonb_build_object(
      'payment_id', pay.id,
      'pack_id', pay.pack_id,
      'amount_thb', pay.amount_thb,
      'coins', pay.coins,
      'bonus_coins', pay.bonus_coins,
      'status', pay.status,
      'provider_charge_id', pay.provider_charge_id,
      'replayed', true
    );
  end if;

  insert into public.gateway_payments (
    user_id, pack_id, client_request_id, amount_thb, coins, bonus_coins, status, metadata
  ) values (
    uid,
    custom_pack_id,
    p_client_request_id,
    p_amount_thb,
    p_amount_thb,
    0,
    'pending',
    jsonb_build_object('pack_name', 'เติมตามจำนวน', 'custom', true)
  )
  returning * into pay;

  return jsonb_build_object(
    'payment_id', pay.id,
    'pack_id', pay.pack_id,
    'amount_thb', pay.amount_thb,
    'coins', pay.coins,
    'bonus_coins', pay.bonus_coins,
    'status', pay.status,
    'provider_charge_id', pay.provider_charge_id,
    'replayed', false
  );
end;
$$;

revoke all on function public.omise_prepare_custom_topup(integer, uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.omise_prepare_custom_topup(integer, uuid) to authenticated;
