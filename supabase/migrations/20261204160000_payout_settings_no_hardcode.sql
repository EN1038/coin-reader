-- ทุกจุดที่คำนวณเงินถอนต้องอ่านค่าจากตั้งค่าแพลตฟอร์ม (/admin/payouts) ไม่ฝังตัวเลขในโค้ด
--  • ขั้นต่ำถอนคริปโต (เดิมฝัง 3,000 ใน request_payout) → platform_settings.crypto_minimum_payout
--  • อัตรา Diamond→บาท: บันทึกอัตราไว้กับคำขอถอนทุกรายการ (payout_requests.baht_rate) ตอนสร้างคำขอ
--    เพื่อให้ยอดโอนเป็นบาทของคำขอเก่าไม่เปลี่ยนเมื่อแอดมินปรับอัตราทีหลัง
--  • admin_list_payouts คืนค่าธรรมเนียมและอัตราบาทด้วย (แอดมินเห็นยอดที่ต้องโอนจริง)
--  • ตัด coalesce(..., 20/200/20000) ที่ซ้ำซ้อนออก (คอลัมน์เป็น not null อยู่แล้ว)
-- ไม่มี begin/commit (ตามกติกา supabase/db-migrate.mjs)

-- ── 1) ขั้นต่ำถอนคริปโตที่แอดมินตั้งได้ ─────────────────────────────────
alter table public.platform_settings
  add column if not exists crypto_minimum_payout numeric(18,2) not null default 3000
  check (crypto_minimum_payout > 0);

-- ── 2) อัตราบาทต่อคำขอถอน (snapshot) ────────────────────────────────────
alter table public.payout_requests
  add column if not exists baht_rate numeric(18,6) check (baht_rate > 0);

update public.payout_requests
set baht_rate = (select diamond_to_baht_rate from public.platform_settings where singleton = true)
where baht_rate is null;

create or replace function public.tg_payout_snapshot_baht_rate()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.baht_rate is null then
    select s.diamond_to_baht_rate into strict new.baht_rate
    from public.platform_settings s
    where s.singleton = true;
  end if;
  return new;
end;
$$;

revoke all on function public.tg_payout_snapshot_baht_rate() from public, anon, authenticated, service_role;

drop trigger if exists payout_snapshot_baht_rate on public.payout_requests;
create trigger payout_snapshot_baht_rate
  before insert on public.payout_requests
  for each row execute function public.tg_payout_snapshot_baht_rate();

-- ── 3) request_payout: ขั้นต่ำคริปโตจากตั้งค่า (ไม่ฝัง 3000) ────────────
create or replace function public.request_payout(p_amount numeric, p_bank_document uuid, p_request uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_method text;
  v_crypto_min numeric;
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

  if v_method = 'crypto' then
    select s.crypto_minimum_payout into strict v_crypto_min
    from public.platform_settings s
    where s.singleton = true;
    if p_amount is null or p_amount < v_crypto_min then
      raise exception 'PAYOUT_UNAVAILABLE';
    end if;
  end if;

  return public.request_payout_core(p_amount, p_bank_document, p_request);
end;
$$;

revoke all on function public.request_payout(numeric, uuid, uuid) from public, anon, service_role;
grant execute on function public.request_payout(numeric, uuid, uuid) to authenticated;

-- ── 4) request_payout_core: ตัด fallback ฝังค่า (เนื้อหาอื่นเหมือน 0077) ─
create or replace function public.request_payout_core(p_amount numeric, p_bank_document uuid, p_request uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  a public.authors;
  existing public.payout_requests;
  result uuid;
  st public.author_tier_state;
  def public.writer_tier_defs;
  profile public.author_payout_profiles;
  used integer := 0;
  platform_min numeric;
  extra_fee numeric;
  eff_min numeric;
  eff_max numeric;
  fee numeric(18,2) := 0;
  avail numeric;
begin
  select * into a from public.authors where user_id = auth.uid() and status = 'approved' for update;
  if not found then raise exception 'AUTHOR_UNAVAILABLE'; end if;

  select * into existing from public.payout_requests where author_id = a.id and client_request_id = p_request;
  if found then
    if existing.amount <> p_amount then raise exception 'IDEMPOTENCY_CONFLICT'; end if;
    return existing.id;
  end if;

  select * into profile from public.author_payout_profiles where author_id = a.id;
  if not found or profile.method is null or profile.terms_accepted_at is null then
    raise exception 'PAYOUT_PROFILE_REQUIRED';
  end if;

  st := public.ensure_author_tier_state(a.id);
  select * into strict def from public.writer_tier_defs where id = st.tier_id;
  select minimum_payout, payout_extra_fee
    into strict platform_min, extra_fee
  from public.platform_settings
  where singleton = true;

  eff_min := greatest(coalesce(def.payout_min, platform_min), platform_min);
  eff_max := def.payout_max;

  if p_amount is null
     or p_amount <> round(p_amount, 2)
     or p_amount < eff_min
     or p_amount > eff_max then
    raise exception 'PAYOUT_UNAVAILABLE';
  end if;

  if def.payouts_per_month is not null then
    select count(*)::int into used
    from public.payout_requests pr
    where pr.author_id = a.id
      and to_char(timezone('Asia/Bangkok', pr.created_at), 'YYYY-MM') = st.month_key
      and pr.status <> 'rejected';
    if used >= def.payouts_per_month then
      fee := extra_fee;
    end if;
  end if;

  avail := public.writer_available(a.id);
  if (p_amount + fee) > avail then
    raise exception 'PAYOUT_UNAVAILABLE';
  end if;

  if exists (select 1 from public.works where author_id = a.id and status in ('suspended', 'takedown')) then
    raise exception 'AUTHOR_FUNDS_HELD';
  end if;

  insert into public.payout_requests(author_id, amount, fee_amount, bank_document_id, client_request_id)
  values (a.id, p_amount, fee, p_bank_document, p_request)
  returning id into result;
  return result;
end;
$$;

revoke all on function public.request_payout_core(numeric, uuid, uuid) from public, anon, authenticated, service_role;

-- ── 5) my_writer_finance: ส่งขั้นต่ำคริปโต + ตัดค่า default ฝัง ─────────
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
  extra_fee numeric;
  platform_min numeric;
  crypto_min numeric;
  hold integer;
  d2g numeric;
  d2b numeric;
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
    s.minimum_payout,
    s.crypto_minimum_payout,
    s.payout_extra_fee,
    s.hold_days,
    s.diamond_to_gold_rate,
    s.diamond_to_baht_rate
  into strict platform_min, crypto_min, extra_fee, hold, d2g, d2b
  from public.platform_settings s
  where s.singleton = true;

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
    'crypto_minimum_payout', crypto_min,
    'payout_extra_fee', extra_fee,
    'hold_days', hold,
    'diamond_to_gold_rate', d2g,
    'diamond_to_baht_rate', d2b
  );
end;
$$;

revoke all on function public.my_writer_finance() from public, anon, authenticated, service_role;
grant execute on function public.my_writer_finance() to authenticated;

-- ── 6) ตั้งค่าแพลตฟอร์ม (แอดมิน): เพิ่มขั้นต่ำคริปโต ─────────────────────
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
    'crypto_minimum_payout', row.crypto_minimum_payout,
    'payout_extra_fee', row.payout_extra_fee,
    'hold_days', row.hold_days,
    'diamond_to_gold_rate', row.diamond_to_gold_rate,
    'diamond_to_baht_rate', row.diamond_to_baht_rate
  );
end;
$$;

-- เพิ่มพารามิเตอร์ใหม่ → ลบ overload 5 อาร์กิวเมนต์เดิมก่อน กันเรียกกำกวม
drop function if exists public.admin_update_payout_platform_settings(numeric, numeric, integer, numeric, numeric);

create or replace function public.admin_update_payout_platform_settings(
  p_minimum_payout numeric default null,
  p_payout_extra_fee numeric default null,
  p_hold_days integer default null,
  p_diamond_to_gold_rate numeric default null,
  p_diamond_to_baht_rate numeric default null,
  p_crypto_minimum_payout numeric default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  row public.platform_settings%rowtype;
  min_p numeric;
  crypto_min numeric;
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
  crypto_min := coalesce(p_crypto_minimum_payout, row.crypto_minimum_payout);
  fee := coalesce(p_payout_extra_fee, row.payout_extra_fee);
  hold := coalesce(p_hold_days, row.hold_days);
  rate := coalesce(p_diamond_to_gold_rate, row.diamond_to_gold_rate);
  baht := coalesce(p_diamond_to_baht_rate, row.diamond_to_baht_rate);

  if min_p is null or min_p < 0.01 or min_p <> round(min_p, 2) then
    raise exception 'INVALID_MINIMUM_PAYOUT';
  end if;
  if crypto_min is null or crypto_min < 0.01 or crypto_min <> round(crypto_min, 2) then
    raise exception 'INVALID_CRYPTO_MINIMUM_PAYOUT';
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
      crypto_minimum_payout = crypto_min,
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
      'crypto_minimum_payout', row.crypto_minimum_payout,
      'payout_extra_fee', row.payout_extra_fee,
      'hold_days', row.hold_days,
      'diamond_to_gold_rate', row.diamond_to_gold_rate,
      'diamond_to_baht_rate', row.diamond_to_baht_rate
    )
  );

  return jsonb_build_object(
    'minimum_payout', row.minimum_payout,
    'crypto_minimum_payout', row.crypto_minimum_payout,
    'payout_extra_fee', row.payout_extra_fee,
    'hold_days', row.hold_days,
    'diamond_to_gold_rate', row.diamond_to_gold_rate,
    'diamond_to_baht_rate', row.diamond_to_baht_rate
  );
end;
$$;

revoke all on function public.admin_get_payout_platform_settings()
  from public, anon, authenticated, service_role;
grant execute on function public.admin_get_payout_platform_settings() to authenticated;

revoke all on function public.admin_update_payout_platform_settings(numeric, numeric, integer, numeric, numeric, numeric)
  from public, anon, authenticated, service_role;
grant execute on function public.admin_update_payout_platform_settings(numeric, numeric, integer, numeric, numeric, numeric)
  to authenticated;

-- ── 7) คิวถอน (แอดมิน): คืนค่าธรรมเนียม + อัตราบาท เพื่อคำนวณยอดโอน ─────
drop function if exists public.admin_list_payouts(text);

create or replace function public.admin_list_payouts(p_status text default null)
returns table (
  id uuid,
  author_id uuid,
  author_name text,
  amount numeric,
  fee_amount numeric,
  baht_rate numeric,
  status text,
  bank_document_id uuid,
  bank_verified boolean,
  created_at timestamptz,
  paid_at timestamptz,
  admin_notes text
)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_admin('finance') then raise exception 'FORBIDDEN'; end if;
  return query
  select
    r.id,
    r.author_id,
    a.display_name,
    r.amount,
    r.fee_amount,
    r.baht_rate,
    r.status::text,
    r.bank_document_id,
    (d.verified_at is not null),
    r.created_at,
    r.paid_at,
    r.admin_notes
  from public.payout_requests r
  join public.authors a on a.id = r.author_id
  left join public.author_documents d on d.id = r.bank_document_id
  where p_status is null or p_status = 'all' or r.status::text = p_status
  order by r.created_at desc
  limit 200;
end;
$$;

revoke all on function public.admin_list_payouts(text) from public, anon, authenticated, service_role;
grant execute on function public.admin_list_payouts(text) to authenticated;

notify pgrst, 'reload schema';
