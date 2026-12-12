-- Reader top-up pricing is managed in the admin UI and enforced by payment preparation RPCs.
-- Both PromptPay and the planned bank-transfer provider use the same amount-to-Gold rule.

create table if not exists public.reader_topup_pricing_settings (
  singleton boolean primary key default true check (singleton),
  minimum_thb integer not null default 50,
  custom_minimum_thb integer not null default 100,
  maximum_thb integer not null default 30000,
  fee_threshold_thb integer not null default 100,
  fee_gold integer not null default 5,
  updated_at timestamptz not null default now(),
  constraint reader_topup_pricing_settings_ranges check (
    minimum_thb >= 20
    and custom_minimum_thb >= minimum_thb
    and maximum_thb >= custom_minimum_thb
    and maximum_thb <= 150000
    and fee_threshold_thb >= minimum_thb
    and fee_threshold_thb <= maximum_thb
    and fee_gold >= 0
    and fee_gold < minimum_thb
  )
);

alter table public.reader_topup_pricing_settings enable row level security;
revoke all on public.reader_topup_pricing_settings from public, anon, authenticated, service_role;

insert into public.reader_topup_pricing_settings (singleton)
values (true)
on conflict (singleton) do nothing;

create or replace function public.reader_topup_pricing()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.reader_topup_pricing_settings%rowtype;
begin
  if auth.uid() is null then
    raise exception 'LOGIN_REQUIRED';
  end if;
  select * into strict s from public.reader_topup_pricing_settings where singleton = true;
  return jsonb_build_object(
    'minimum_thb', s.minimum_thb,
    'custom_minimum_thb', s.custom_minimum_thb,
    'maximum_thb', s.maximum_thb,
    'fee_threshold_thb', s.fee_threshold_thb,
    'fee_gold', s.fee_gold
  );
end;
$$;

create or replace function public.admin_get_reader_topup_pricing()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.reader_topup_pricing_settings%rowtype;
begin
  if not public.is_admin('superadmin') then
    raise exception 'FORBIDDEN';
  end if;
  select * into strict s from public.reader_topup_pricing_settings where singleton = true;
  return jsonb_build_object(
    'minimum_thb', s.minimum_thb,
    'custom_minimum_thb', s.custom_minimum_thb,
    'maximum_thb', s.maximum_thb,
    'fee_threshold_thb', s.fee_threshold_thb,
    'fee_gold', s.fee_gold
  );
end;
$$;

create or replace function public.admin_update_reader_topup_pricing(p_patch jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.reader_topup_pricing_settings%rowtype;
  v_minimum integer;
  v_custom_minimum integer;
  v_maximum integer;
  v_fee_threshold integer;
  v_fee_gold integer;
begin
  if not public.is_admin('superadmin') then
    raise exception 'FORBIDDEN';
  end if;
  if p_patch is null or jsonb_typeof(p_patch) <> 'object' then
    raise exception 'INVALID_INPUT';
  end if;

  select * into strict s from public.reader_topup_pricing_settings where singleton = true for update;
  v_minimum := coalesce((p_patch->>'minimum_thb')::integer, s.minimum_thb);
  v_custom_minimum := coalesce((p_patch->>'custom_minimum_thb')::integer, s.custom_minimum_thb);
  v_maximum := coalesce((p_patch->>'maximum_thb')::integer, s.maximum_thb);
  v_fee_threshold := coalesce((p_patch->>'fee_threshold_thb')::integer, s.fee_threshold_thb);
  v_fee_gold := coalesce((p_patch->>'fee_gold')::integer, s.fee_gold);

  if v_minimum < 20 or v_custom_minimum < v_minimum or v_maximum < v_custom_minimum
     or v_maximum > 150000 or v_fee_threshold < v_minimum
     or v_fee_threshold > v_maximum or v_fee_gold < 0 or v_fee_gold >= v_minimum then
    raise exception 'INVALID_TOPUP_PRICING';
  end if;

  update public.reader_topup_pricing_settings
  set minimum_thb = v_minimum,
      custom_minimum_thb = v_custom_minimum,
      maximum_thb = v_maximum,
      fee_threshold_thb = v_fee_threshold,
      fee_gold = v_fee_gold,
      updated_at = now()
  where singleton = true
  returning * into s;

  insert into public.audit_log(actor_id, action, target_table, target_id, after_data)
  values (
    auth.uid(),
    'ADMIN_UPDATE_READER_TOPUP_PRICING',
    'reader_topup_pricing_settings',
    'singleton',
    jsonb_build_object(
      'minimum_thb', s.minimum_thb,
      'custom_minimum_thb', s.custom_minimum_thb,
      'maximum_thb', s.maximum_thb,
      'fee_threshold_thb', s.fee_threshold_thb,
      'fee_gold', s.fee_gold
    )
  );

  return jsonb_build_object(
    'minimum_thb', s.minimum_thb,
    'custom_minimum_thb', s.custom_minimum_thb,
    'maximum_thb', s.maximum_thb,
    'fee_threshold_thb', s.fee_threshold_thb,
    'fee_gold', s.fee_gold
  );
end;
$$;

revoke all on function public.reader_topup_pricing() from public, anon, authenticated, service_role;
grant execute on function public.reader_topup_pricing() to authenticated;
revoke all on function public.admin_get_reader_topup_pricing() from public, anon, authenticated, service_role;
grant execute on function public.admin_get_reader_topup_pricing() to authenticated;
revoke all on function public.admin_update_reader_topup_pricing(jsonb) from public, anon, authenticated, service_role;
grant execute on function public.admin_update_reader_topup_pricing(jsonb) to authenticated;

-- Pack coin values are stored as their undiscounted THB equivalent; charge preparation
-- applies the one shared Gold fee rule below. Keep historical gateway payment rows intact.
update public.coin_packs set coins = amount_thb;

create or replace function public.admin_upsert_coin_pack(
  p_id uuid,
  p_name text,
  p_coins numeric,
  p_bonus_coins numeric,
  p_amount_thb numeric,
  p_active boolean default true,
  p_bonus_claim_limit integer default 0
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  row public.coin_packs;
  v_coins numeric(18,2);
  v_bonus numeric(18,2);
  v_thb numeric(12,2);
  v_name text;
  v_limit integer;
begin
  if not public.is_admin('superadmin') then
    raise exception 'FORBIDDEN';
  end if;
  v_name := trim(coalesce(p_name, ''));
  if length(v_name) < 1 or length(v_name) > 80 then
    raise exception 'INVALID_NAME';
  end if;
  v_thb := round(coalesce(p_amount_thb, 0), 2);
  v_coins := v_thb;
  v_bonus := round(coalesce(p_bonus_coins, 0), 2);
  v_limit := coalesce(p_bonus_claim_limit, 0);
  if v_thb < 0.01 or v_thb > 1000000 then raise exception 'INVALID_AMOUNT'; end if;
  if v_bonus < 0 or v_bonus > 1000000 then raise exception 'INVALID_BONUS'; end if;
  if v_limit < 0 or v_limit > 1000000 then raise exception 'INVALID_BONUS_LIMIT'; end if;

  if p_id is not null then
    select * into row from public.coin_packs where id = p_id for update;
    if not found then raise exception 'NOT_FOUND'; end if;
    update public.coin_packs
    set name = v_name,
        coins = v_coins,
        bonus_coins = v_bonus,
        amount_thb = v_thb,
        active = coalesce(p_active, active),
        bonus_claim_limit = v_limit,
        is_example_data = false
    where id = p_id
    returning * into row;
  else
    insert into public.coin_packs (
      name, coins, bonus_coins, amount_thb, active, bonus_claim_limit, is_example_data
    ) values (
      v_name, v_coins, v_bonus, v_thb, coalesce(p_active, true), v_limit, false
    ) returning * into row;
  end if;

  return jsonb_build_object(
    'id', row.id,
    'name', row.name,
    'coins', row.coins,
    'bonus_coins', row.bonus_coins,
    'bonus_claim_limit', row.bonus_claim_limit,
    'amount_thb', row.amount_thb,
    'active', row.active,
    'is_example_data', row.is_example_data
  );
end;
$$;

revoke all on function public.admin_upsert_coin_pack(uuid, text, numeric, numeric, numeric, boolean, integer)
  from public, anon, authenticated, service_role;
grant execute on function public.admin_upsert_coin_pack(uuid, text, numeric, numeric, numeric, boolean, integer)
  to authenticated;

create or replace function public.omise_prepare_topup(p_pack uuid, p_client_request_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  pack public.coin_packs%rowtype;
  pay public.gateway_payments%rowtype;
  pricing public.reader_topup_pricing_settings%rowtype;
  amount numeric(12,2);
  coins numeric(18,2);
  fee numeric(18,2);
  bonus numeric(18,2);
begin
  if uid is null then raise exception 'LOGIN_REQUIRED'; end if;
  if p_pack is null or p_client_request_id is null then raise exception 'INVALID_INPUT'; end if;
  perform 1 from public.profiles where id = uid and status = 'active' for update;
  if not found then raise exception 'ACCOUNT_UNAVAILABLE'; end if;

  select * into pay from public.gateway_payments
  where user_id = uid and client_request_id = p_client_request_id;
  if found then
    if pay.pack_id <> p_pack then raise exception 'IDEMPOTENCY_CONFLICT'; end if;
    return jsonb_build_object(
      'payment_id', pay.id, 'pack_id', pay.pack_id, 'amount_thb', pay.amount_thb,
      'coins', pay.coins, 'bonus_coins', pay.bonus_coins, 'status', pay.status,
      'provider_charge_id', pay.provider_charge_id, 'replayed', true
    );
  end if;

  select * into strict pricing from public.reader_topup_pricing_settings where singleton = true for share;
  select * into pack from public.coin_packs where id = p_pack and active = true for share;
  if not found then raise exception 'PACK_NOT_FOUND'; end if;

  amount := round(coalesce(pack.amount_thb, 0), 2);
  if amount < pricing.minimum_thb or amount > pricing.maximum_thb then
    raise exception 'INVALID_AMOUNT';
  end if;
  fee := case when amount < pricing.fee_threshold_thb then pricing.fee_gold else 0 end;
  coins := round(amount - fee, 2);
  bonus := round(coalesce(pack.bonus_coins, 0), 2);
  if coins < 0.01 then raise exception 'INVALID_PACK'; end if;

  insert into public.gateway_payments (
    user_id, pack_id, client_request_id, amount_thb, coins, bonus_coins, status, metadata
  ) values (
    uid, p_pack, p_client_request_id, amount, coins, bonus, 'pending',
    jsonb_build_object(
      'pack_name', pack.name,
      'topup_pricing', jsonb_build_object(
        'fee_gold', fee,
        'fee_threshold_thb', pricing.fee_threshold_thb
      )
    )
  ) returning * into pay;

  return jsonb_build_object(
    'payment_id', pay.id, 'pack_id', pay.pack_id, 'amount_thb', pay.amount_thb,
    'coins', pay.coins, 'bonus_coins', pay.bonus_coins, 'status', pay.status,
    'provider_charge_id', pay.provider_charge_id, 'replayed', false
  );
end;
$$;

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
  pricing public.reader_topup_pricing_settings%rowtype;
  fee integer;
  coins integer;
begin
  if uid is null then raise exception 'LOGIN_REQUIRED'; end if;
  if p_amount_thb is null or p_client_request_id is null then raise exception 'INVALID_INPUT'; end if;
  select * into strict pricing from public.reader_topup_pricing_settings where singleton = true for share;
  if p_amount_thb < pricing.custom_minimum_thb or p_amount_thb > pricing.maximum_thb then
    raise exception 'INVALID_AMOUNT';
  end if;
  perform 1 from public.profiles where id = uid and status = 'active' for update;
  if not found then raise exception 'ACCOUNT_UNAVAILABLE'; end if;

  select * into pay from public.gateway_payments
  where user_id = uid and client_request_id = p_client_request_id;
  if found then
    if pay.pack_id <> custom_pack_id or pay.amount_thb <> p_amount_thb then
      raise exception 'IDEMPOTENCY_CONFLICT';
    end if;
    return jsonb_build_object(
      'payment_id', pay.id, 'pack_id', pay.pack_id, 'amount_thb', pay.amount_thb,
      'coins', pay.coins, 'bonus_coins', pay.bonus_coins, 'status', pay.status,
      'provider_charge_id', pay.provider_charge_id, 'replayed', true
    );
  end if;

  fee := case when p_amount_thb < pricing.fee_threshold_thb then pricing.fee_gold else 0 end;
  coins := p_amount_thb - fee;
  if coins < 1 then raise exception 'INVALID_AMOUNT'; end if;
  insert into public.gateway_payments (
    user_id, pack_id, client_request_id, amount_thb, coins, bonus_coins, status, metadata
  ) values (
    uid, custom_pack_id, p_client_request_id, p_amount_thb, coins, 0, 'pending',
    jsonb_build_object(
      'pack_name', 'เติมตามจำนวน', 'custom', true,
      'topup_pricing', jsonb_build_object(
        'fee_gold', fee,
        'fee_threshold_thb', pricing.fee_threshold_thb
      )
    )
  ) returning * into pay;

  return jsonb_build_object(
    'payment_id', pay.id, 'pack_id', pay.pack_id, 'amount_thb', pay.amount_thb,
    'coins', pay.coins, 'bonus_coins', pay.bonus_coins, 'status', pay.status,
    'provider_charge_id', pay.provider_charge_id, 'replayed', false
  );
end;
$$;

revoke all on function public.omise_prepare_topup(uuid, uuid) from public, anon, authenticated, service_role;
grant execute on function public.omise_prepare_topup(uuid, uuid) to authenticated;
revoke all on function public.omise_prepare_custom_topup(integer, uuid) from public, anon, authenticated, service_role;
grant execute on function public.omise_prepare_custom_topup(integer, uuid) to authenticated;

