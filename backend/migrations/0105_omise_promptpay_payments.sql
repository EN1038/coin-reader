-- 0105: Omise PromptPay gateway payments (pending → webhook complete → Gold)
-- NOTE: apply-0105.mjs runs `alter type … gateway_topup` in a separate commit first
-- (Postgres cannot use a new enum label in the same transaction that adds it).

create table if not exists public.gateway_payments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id),
  pack_id uuid not null references public.coin_packs(id),
  client_request_id uuid not null,
  provider text not null default 'omise' check (provider = 'omise'),
  provider_charge_id text unique,
  provider_event_id text unique,
  status text not null default 'pending'
    check (status in ('pending', 'successful', 'failed', 'expired')),
  amount_thb numeric(12, 2) not null check (amount_thb > 0),
  coins numeric(18, 2) not null check (coins > 0),
  bonus_coins numeric(18, 2) not null default 0 check (bonus_coins >= 0),
  currency text not null default 'THB' check (currency = 'THB'),
  transaction_id uuid unique references public.ledger_transactions(id),
  bonus_transaction_id uuid unique references public.ledger_transactions(id),
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  completed_at timestamptz,
  unique (user_id, client_request_id)
);

create index if not exists gateway_payments_user_created
  on public.gateway_payments (user_id, created_at desc);
create index if not exists gateway_payments_status_created
  on public.gateway_payments (status, created_at desc);

alter table public.gateway_payments enable row level security;

drop policy if exists gateway_payments_self on public.gateway_payments;
create policy gateway_payments_self on public.gateway_payments
  for select to authenticated
  using (user_id = auth.uid() or public.is_admin('finance'));

grant select on public.gateway_payments to authenticated;
grant select, update on public.gateway_payments to service_role;

-- Authenticated: snapshot pack + create pending payment (idempotent by client_request_id)
create or replace function public.omise_prepare_topup(
  p_pack uuid,
  p_client_request_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  pack public.coin_packs%rowtype;
  pay public.gateway_payments%rowtype;
  amount numeric(12, 2);
  coins numeric(18, 2);
  bonus numeric(18, 2);
begin
  if uid is null then
    raise exception 'LOGIN_REQUIRED';
  end if;
  if p_pack is null or p_client_request_id is null then
    raise exception 'INVALID_INPUT';
  end if;

  perform 1 from public.profiles where id = uid and status = 'active' for update;
  if not found then
    raise exception 'ACCOUNT_UNAVAILABLE';
  end if;

  select * into pay
  from public.gateway_payments
  where user_id = uid and client_request_id = p_client_request_id;
  if found then
    if pay.pack_id <> p_pack then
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

  select * into pack
  from public.coin_packs
  where id = p_pack and active = true
  for share;
  if not found then
    raise exception 'PACK_NOT_FOUND';
  end if;

  amount := round(coalesce(pack.amount_thb, 0), 2);
  coins := round(coalesce(pack.coins, 0), 2);
  bonus := round(coalesce(pack.bonus_coins, 0), 2);
  if amount < 1 or coins < 0.01 then
    raise exception 'INVALID_PACK';
  end if;

  insert into public.gateway_payments (
    user_id, pack_id, client_request_id, amount_thb, coins, bonus_coins, status, metadata
  ) values (
    uid,
    p_pack,
    p_client_request_id,
    amount,
    coins,
    bonus,
    'pending',
    jsonb_build_object('pack_name', pack.name)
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

revoke all on function public.omise_prepare_topup(uuid, uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.omise_prepare_topup(uuid, uuid) to authenticated;

-- Service role: attach Omise charge id to pending payment
create or replace function public.omise_attach_charge(
  p_payment_id uuid,
  p_charge_id text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  pay public.gateway_payments%rowtype;
begin
  if p_payment_id is null or p_charge_id is null or length(trim(p_charge_id)) < 8 then
    raise exception 'INVALID_INPUT';
  end if;

  select * into pay
  from public.gateway_payments
  where id = p_payment_id
  for update;
  if not found then
    raise exception 'PAYMENT_NOT_FOUND';
  end if;
  if pay.status <> 'pending' then
    raise exception 'PAYMENT_NOT_PENDING';
  end if;
  if pay.provider_charge_id is not null and pay.provider_charge_id <> trim(p_charge_id) then
    raise exception 'CHARGE_ALREADY_ATTACHED';
  end if;

  update public.gateway_payments
  set provider_charge_id = trim(p_charge_id),
      metadata = metadata || jsonb_build_object('charge_attached_at', now())
  where id = p_payment_id
  returning * into pay;

  return jsonb_build_object(
    'payment_id', pay.id,
    'provider_charge_id', pay.provider_charge_id,
    'status', pay.status
  );
end;
$$;

revoke all on function public.omise_attach_charge(uuid, text)
  from public, anon, authenticated, service_role;
grant execute on function public.omise_attach_charge(uuid, text) to service_role;

-- Service role: verify amount + credit Gold (idempotent on charge / event)
create or replace function public.omise_complete_topup(
  p_charge_id text,
  p_event_id text,
  p_amount_satang bigint,
  p_currency text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  pay public.gateway_payments%rowtype;
  pack public.coin_packs%rowtype;
  expected_satang bigint;
  grant_bonus numeric(18, 2) := 0;
  claims public.reader_coin_pack_claims%rowtype;
  eligible boolean;
  tx uuid;
  bonus_tx uuid;
  bal numeric;
  cycle jsonb := jsonb_build_object('applied', false, 'bonus_total', 0);
  cycle_bonus numeric(18, 2) := 0;
begin
  if p_charge_id is null or length(trim(p_charge_id)) < 8 then
    raise exception 'INVALID_CHARGE';
  end if;
  if p_event_id is null or length(trim(p_event_id)) < 8 then
    raise exception 'INVALID_EVENT';
  end if;
  if upper(coalesce(p_currency, '')) <> 'THB' then
    raise exception 'CURRENCY_MISMATCH';
  end if;
  if p_amount_satang is null or p_amount_satang < 100 then
    raise exception 'INVALID_AMOUNT';
  end if;

  select * into pay
  from public.gateway_payments
  where provider_charge_id = trim(p_charge_id)
  for update;
  if not found then
    raise exception 'PAYMENT_NOT_FOUND';
  end if;

  if pay.status = 'successful' then
    if pay.provider_event_id is not null
       and pay.provider_event_id <> trim(p_event_id) then
      -- same charge, duplicate/alternate event — treat as replay
      null;
    end if;
    bal := public.wallet_balance(pay.user_id);
    return jsonb_build_object(
      'payment_id', pay.id,
      'transaction_id', pay.transaction_id,
      'status', pay.status,
      'balance', bal,
      'replayed', true
    );
  end if;

  if pay.status <> 'pending' then
    raise exception 'PAYMENT_NOT_PENDING';
  end if;

  expected_satang := round(pay.amount_thb * 100)::bigint;
  if p_amount_satang <> expected_satang then
    raise exception 'AMOUNT_MISMATCH';
  end if;

  perform 1 from public.profiles where id = pay.user_id and status = 'active' for update;
  if not found then
    raise exception 'ACCOUNT_UNAVAILABLE';
  end if;

  select * into pack from public.coin_packs where id = pay.pack_id for share;

  insert into public.reader_coin_pack_claims (user_id, pack_id, purchase_count, bonus_claim_count, updated_at)
  values (pay.user_id, pay.pack_id, 0, 0, now())
  on conflict (user_id, pack_id) do nothing;

  select * into claims
  from public.reader_coin_pack_claims
  where user_id = pay.user_id and pack_id = pay.pack_id
  for update;

  eligible := pay.bonus_coins >= 0.01
    and (
      coalesce(pack.bonus_claim_limit, 0) = 0
      or claims.bonus_claim_count < pack.bonus_claim_limit
    );
  if eligible then
    grant_bonus := pay.bonus_coins;
  end if;

  insert into public.ledger_transactions(kind, actor_id, reason)
  values (
    'gateway_topup',
    pay.user_id,
    format('Omise PromptPay «%s» %s THB → %s Gold', coalesce(pack.name, pay.pack_id::text), pay.amount_thb, pay.coins)
  )
  returning id into tx;

  insert into public.coin_ledger(transaction_id, account, amount)
  values (tx, 'clearing', -pay.coins);
  insert into public.coin_ledger(transaction_id, account, user_id, amount)
  values (tx, 'wallet', pay.user_id, pay.coins);

  cycle := public.apply_reader_topup_cycle(pay.user_id, pay.coins, tx);
  cycle_bonus := coalesce((cycle->>'bonus_total')::numeric, 0);

  if grant_bonus >= 0.01 then
    insert into public.ledger_transactions(kind, actor_id, reason)
    values (
      'gateway_topup',
      pay.user_id,
      format('โบนัสแพ็ก Omise «%s» +%s Gold', coalesce(pack.name, pay.pack_id::text), grant_bonus)
    )
    returning id into bonus_tx;

    insert into public.coin_ledger(transaction_id, account, user_id, amount)
    values (bonus_tx, 'wallet', pay.user_id, grant_bonus);
    insert into public.coin_ledger(transaction_id, account, amount)
    values (bonus_tx, 'clearing', -grant_bonus);
  end if;

  update public.reader_coin_pack_claims
  set purchase_count = purchase_count + 1,
      bonus_claim_count = bonus_claim_count + case when grant_bonus >= 0.01 then 1 else 0 end,
      updated_at = now()
  where user_id = pay.user_id and pack_id = pay.pack_id;

  update public.gateway_payments
  set status = 'successful',
      provider_event_id = trim(p_event_id),
      transaction_id = tx,
      bonus_transaction_id = bonus_tx,
      completed_at = now(),
      metadata = metadata || jsonb_build_object(
        'pack_bonus_granted', grant_bonus,
        'cycle_bonus', cycle_bonus
      )
  where id = pay.id
  returning * into pay;

  insert into public.audit_log(actor_id, action, target_table, target_id, after_data)
  values (
    pay.user_id,
    'OMISE_TOPUP_COMPLETE',
    'gateway_payments',
    pay.id::text,
    jsonb_build_object(
      'charge_id', trim(p_charge_id),
      'event_id', trim(p_event_id),
      'amount_thb', pay.amount_thb,
      'coins', pay.coins,
      'pack_bonus_granted', grant_bonus,
      'cycle_bonus', cycle_bonus,
      'transaction_id', tx,
      'bonus_tx', bonus_tx
    )
  );

  bal := public.wallet_balance(pay.user_id);
  return jsonb_build_object(
    'payment_id', pay.id,
    'transaction_id', tx,
    'status', 'successful',
    'coins_added', pay.coins + grant_bonus + cycle_bonus,
    'paid_coins', pay.coins,
    'pack_bonus', grant_bonus,
    'cycle_bonus', cycle_bonus,
    'balance', bal,
    'replayed', false
  );
end;
$$;

revoke all on function public.omise_complete_topup(text, text, bigint, text)
  from public, anon, authenticated, service_role;
grant execute on function public.omise_complete_topup(text, text, bigint, text) to service_role;

-- Service role: mark pending charge failed/expired without credit
create or replace function public.omise_mark_topup_failed(
  p_charge_id text,
  p_event_id text,
  p_status text default 'failed'
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  pay public.gateway_payments%rowtype;
  st text := lower(coalesce(nullif(trim(p_status), ''), 'failed'));
begin
  if st not in ('failed', 'expired') then
    st := 'failed';
  end if;
  if p_charge_id is null or length(trim(p_charge_id)) < 8 then
    raise exception 'INVALID_CHARGE';
  end if;

  select * into pay
  from public.gateway_payments
  where provider_charge_id = trim(p_charge_id)
  for update;
  if not found then
    raise exception 'PAYMENT_NOT_FOUND';
  end if;
  if pay.status = 'successful' then
    return jsonb_build_object('payment_id', pay.id, 'status', pay.status, 'ignored', true);
  end if;
  if pay.status <> 'pending' then
    return jsonb_build_object('payment_id', pay.id, 'status', pay.status, 'replayed', true);
  end if;

  update public.gateway_payments
  set status = st,
      provider_event_id = coalesce(nullif(trim(p_event_id), ''), provider_event_id),
      completed_at = now(),
      metadata = metadata || jsonb_build_object('fail_status', st)
  where id = pay.id
  returning * into pay;

  return jsonb_build_object('payment_id', pay.id, 'status', pay.status, 'replayed', false);
end;
$$;

revoke all on function public.omise_mark_topup_failed(text, text, text)
  from public, anon, authenticated, service_role;
grant execute on function public.omise_mark_topup_failed(text, text, text) to service_role;

-- Authenticated: poll own payment status (UI after PromptPay QR)
create or replace function public.omise_get_payment_status(p_payment_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  pay public.gateway_payments%rowtype;
  bal numeric;
begin
  if uid is null then
    raise exception 'LOGIN_REQUIRED';
  end if;
  if p_payment_id is null then
    raise exception 'INVALID_INPUT';
  end if;

  select * into pay
  from public.gateway_payments
  where id = p_payment_id;
  if not found then
    raise exception 'PAYMENT_NOT_FOUND';
  end if;
  if pay.user_id <> uid and not public.is_admin('finance') then
    raise exception 'FORBIDDEN';
  end if;

  bal := public.wallet_balance(pay.user_id);
  return jsonb_build_object(
    'payment_id', pay.id,
    'status', pay.status,
    'pack_id', pay.pack_id,
    'amount_thb', pay.amount_thb,
    'coins', pay.coins,
    'bonus_coins', pay.bonus_coins,
    'provider_charge_id', pay.provider_charge_id,
    'transaction_id', pay.transaction_id,
    'balance', bal,
    'completed_at', pay.completed_at
  );
end;
$$;

revoke all on function public.omise_get_payment_status(uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.omise_get_payment_status(uuid) to authenticated;
