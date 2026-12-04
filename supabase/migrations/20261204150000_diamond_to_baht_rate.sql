-- อัตราแลกเปลี่ยน Diamond → บาท (แสดงที่หน้าถอนเงินของ Creator) — แอดมินตั้งที่ /admin/payouts
-- เพิ่มคอลัมน์ platform_settings.diamond_to_baht_rate (ค่าเริ่มต้น 1 = 1 Diamond : 1 บาท)
-- และขยาย my_writer_finance / admin_get_payout_platform_settings / admin_update_payout_platform_settings
-- ไม่มี begin/commit (ตามกติกา supabase/db-migrate.mjs)

alter table public.platform_settings
  add column if not exists diamond_to_baht_rate numeric(18,6) not null default 1
  check (diamond_to_baht_rate > 0 and diamond_to_baht_rate <= 100000);

create or replace function public.my_writer_finance()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  a public.authors;
  avail numeric;
  diamond_bal numeric;
  ach jsonb;
  bank uuid;
  bank_ok boolean := false;
  profile public.author_payout_profiles;
  profile_json jsonb := null;
  complete boolean := false;
  extra_fee numeric := 20;
  platform_min numeric := 200;
  hold integer := 0;
  d2g numeric := 1;
  d2b numeric := 1;
begin
  if auth.uid() is null then raise exception 'UNAUTHORIZED'; end if;
  select * into a from public.authors where user_id = auth.uid();
  if not found then raise exception 'AUTHOR_NOT_FOUND'; end if;
  avail := public.writer_available(a.id);
  select coalesce(sum(amount), 0) into diamond_bal
  from public.coin_ledger
  where account = 'writer_payable' and author_id = a.id;
  begin
    ach := public.writer_achievement(a.id);
  exception when others then
    ach := '{}'::jsonb;
  end;
  select id, verified_at is not null into bank, bank_ok
  from public.author_documents
  where author_id = a.id and kind = 'bank'
  order by created_at desc
  limit 1;

  select * into profile from public.author_payout_profiles where author_id = a.id;
  if found and profile.method is not null and profile.terms_accepted_at is not null then
    complete := true;
    profile_json := jsonb_build_object(
      'method', profile.method,
      'currency', profile.currency,
      'bank_name', profile.bank_name,
      'account_name', profile.bank_account_name,
      'bank_account_name', profile.bank_account_name,
      'bank_account_number', profile.bank_account_number,
      'crypto_network', profile.crypto_network,
      'crypto_address', profile.crypto_address,
      'terms_accepted_at', profile.terms_accepted_at,
      'updated_at', profile.updated_at
    );
  end if;

  select
    coalesce(minimum_payout, 200),
    coalesce(payout_extra_fee, 20),
    coalesce(hold_days, 0),
    coalesce(diamond_to_gold_rate, 1),
    coalesce(diamond_to_baht_rate, 1)
  into platform_min, extra_fee, hold, d2g, d2b
  from public.platform_settings
  where singleton = true;

  return jsonb_build_object(
    'author_id', a.id,
    'available', avail,
    'diamond_balance', diamond_bal,
    'achievement', ach,
    'bank_document_id', bank,
    'bank_verified', coalesce(bank_ok, false),
    'payout_profile', profile_json,
    'payout_profile_complete', complete,
    'platform_minimum_payout', platform_min,
    'payout_extra_fee', extra_fee,
    'hold_days', hold,
    'diamond_to_gold_rate', d2g,
    'diamond_to_baht_rate', d2b
  );
end;
$$;

revoke all on function public.my_writer_finance() from public, anon, authenticated, service_role;
grant execute on function public.my_writer_finance() to authenticated;

create or replace function public.admin_get_payout_platform_settings()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  row public.platform_settings%rowtype;
begin
  if not public.is_admin('finance') then
    raise exception 'FORBIDDEN';
  end if;
  select * into strict row from public.platform_settings where singleton = true;
  return jsonb_build_object(
    'minimum_payout', row.minimum_payout,
    'payout_extra_fee', coalesce(row.payout_extra_fee, 20),
    'hold_days', coalesce(row.hold_days, 0),
    'diamond_to_gold_rate', coalesce(row.diamond_to_gold_rate, 1),
    'diamond_to_baht_rate', coalesce(row.diamond_to_baht_rate, 1)
  );
end;
$$;

-- เพิ่มพารามิเตอร์ใหม่ → ลบ overload 4 อาร์กิวเมนต์เดิมก่อน กันเรียกกำกวม
drop function if exists public.admin_update_payout_platform_settings(numeric, numeric, integer, numeric);

create or replace function public.admin_update_payout_platform_settings(
  p_minimum_payout numeric default null,
  p_payout_extra_fee numeric default null,
  p_hold_days integer default null,
  p_diamond_to_gold_rate numeric default null,
  p_diamond_to_baht_rate numeric default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  row public.platform_settings%rowtype;
  min_p numeric;
  fee numeric;
  hold integer;
  rate numeric;
  baht numeric;
begin
  if not public.is_admin('finance') then
    raise exception 'FORBIDDEN';
  end if;

  select * into strict row from public.platform_settings where singleton = true for update;
  min_p := coalesce(p_minimum_payout, row.minimum_payout);
  fee := coalesce(p_payout_extra_fee, row.payout_extra_fee, 20);
  hold := coalesce(p_hold_days, row.hold_days, 0);
  rate := coalesce(p_diamond_to_gold_rate, row.diamond_to_gold_rate, 1);
  baht := coalesce(p_diamond_to_baht_rate, row.diamond_to_baht_rate, 1);

  if min_p is null or min_p < 0.01 or min_p <> round(min_p, 2) then
    raise exception 'INVALID_MINIMUM_PAYOUT';
  end if;
  if fee is null or fee < 0 or fee <> round(fee, 2) then
    raise exception 'INVALID_PAYOUT_EXTRA_FEE';
  end if;
  if hold is null or hold < 0 or hold > 365 then
    raise exception 'INVALID_HOLD_DAYS';
  end if;
  if rate is null or rate <= 0 or rate > 1000 then
    raise exception 'INVALID_DIAMOND_TO_GOLD_RATE';
  end if;
  if baht is null or baht <= 0 or baht > 100000 then
    raise exception 'INVALID_DIAMOND_TO_BAHT_RATE';
  end if;

  update public.platform_settings
  set minimum_payout = min_p,
      payout_extra_fee = fee,
      hold_days = hold,
      diamond_to_gold_rate = rate,
      diamond_to_baht_rate = baht,
      updated_at = now()
  where singleton = true
  returning * into row;

  insert into public.audit_log(actor_id, action, target_table, target_id, after_data)
  values (
    auth.uid(),
    'ADMIN_UPDATE_PAYOUT_PLATFORM_SETTINGS',
    'platform_settings',
    'singleton',
    jsonb_build_object(
      'minimum_payout', row.minimum_payout,
      'payout_extra_fee', row.payout_extra_fee,
      'hold_days', row.hold_days,
      'diamond_to_gold_rate', row.diamond_to_gold_rate,
      'diamond_to_baht_rate', row.diamond_to_baht_rate
    )
  );

  return jsonb_build_object(
    'minimum_payout', row.minimum_payout,
    'payout_extra_fee', coalesce(row.payout_extra_fee, 20),
    'hold_days', coalesce(row.hold_days, 0),
    'diamond_to_gold_rate', coalesce(row.diamond_to_gold_rate, 1),
    'diamond_to_baht_rate', coalesce(row.diamond_to_baht_rate, 1)
  );
end;
$$;

revoke all on function public.admin_get_payout_platform_settings()
  from public, anon, authenticated, service_role;
grant execute on function public.admin_get_payout_platform_settings() to authenticated;

revoke all on function public.admin_update_payout_platform_settings(numeric, numeric, integer, numeric, numeric)
  from public, anon, authenticated, service_role;
grant execute on function public.admin_update_payout_platform_settings(numeric, numeric, integer, numeric, numeric)
  to authenticated;

notify pgrst, 'reload schema';
