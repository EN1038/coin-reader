-- Switch new top-ups to Stripe PromptPay while preserving historical Omise rows.
alter table public.gateway_payments
  alter column provider set default 'stripe';

alter table public.gateway_payments
  drop constraint if exists gateway_payments_provider_check;

alter table public.gateway_payments
  add constraint gateway_payments_provider_check check (provider in ('omise', 'stripe'));

-- Keep the old, audited payment logic as an internal implementation during migration,
-- but expose Stripe-named RPCs for every active client/server call.
create or replace function public.stripe_prepare_topup(p_pack uuid, p_client_request_id uuid)
returns jsonb language sql security definer set search_path = '' as $$
  select public.omise_prepare_topup(p_pack, p_client_request_id);
$$;

create or replace function public.stripe_prepare_custom_topup(p_amount_thb integer, p_client_request_id uuid)
returns jsonb language sql security definer set search_path = '' as $$
  select public.omise_prepare_custom_topup(p_amount_thb, p_client_request_id);
$$;

create or replace function public.stripe_get_my_payment(p_payment_id uuid)
returns jsonb language sql security definer set search_path = '' as $$
  select public.omise_get_my_payment(p_payment_id);
$$;

create or replace function public.stripe_attach_my_payment_intent(p_payment_id uuid, p_intent_id text)
returns jsonb language sql security definer set search_path = '' as $$
  select public.omise_attach_my_charge(p_payment_id, p_intent_id);
$$;

create or replace function public.stripe_get_payment_admin(p_payment_id uuid)
returns jsonb language sql security definer set search_path = '' as $$
  select public.omise_get_payment_admin(p_payment_id);
$$;

create or replace function public.stripe_payment_by_intent(p_intent_id text)
returns jsonb language sql security definer set search_path = '' as $$
  select public.omise_payment_by_charge(p_intent_id);
$$;

create or replace function public.stripe_complete_topup(
  p_intent_id text,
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
  if p_intent_id is null or length(trim(p_intent_id)) < 8 then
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
  where provider_charge_id = trim(p_intent_id)
  for update;
  if not found then
    raise exception 'PAYMENT_NOT_FOUND';
  end if;

  if pay.provider <> 'stripe' then
    raise exception 'PAYMENT_GATEWAY_MISMATCH';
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
    format('Stripe PromptPay «%s» %s THB → %s Gold', coalesce(pack.name, pay.pack_id::text), pay.amount_thb, pay.coins)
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
      format('โบนัสแพ็ก Stripe «%s» +%s Gold', coalesce(pack.name, pay.pack_id::text), grant_bonus)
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
    'STRIPE_TOPUP_COMPLETE',
    'gateway_payments',
    pay.id::text,
    jsonb_build_object(
      'charge_id', trim(p_intent_id),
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

revoke all on function public.stripe_complete_topup(text, text, bigint, text)
  from public, anon, authenticated, service_role;
grant execute on function public.stripe_complete_topup(text, text, bigint, text) to service_role;

create or replace function public.stripe_mark_topup_failed(
  p_intent_id text, p_event_id text, p_status text default 'failed'
)
returns jsonb language sql security definer set search_path = '' as $$
  select public.omise_mark_topup_failed(p_intent_id, p_event_id, p_status);
$$;

create or replace function public.stripe_get_payment_status(p_payment_id uuid)
returns jsonb language sql security definer set search_path = '' as $$
  select public.omise_get_payment_status(p_payment_id);
$$;

revoke all on function public.stripe_mark_topup_failed(text, text, text) from public, anon, authenticated, service_role;
grant execute on function public.stripe_mark_topup_failed(text, text, text) to service_role;
revoke all on function public.stripe_get_payment_status(uuid) from public, anon, authenticated, service_role;
grant execute on function public.stripe_get_payment_status(uuid) to authenticated;

-- Expose provider in the owner-only snapshot so APIs reject legacy payment rows.
create or replace function public.omise_get_my_payment(p_payment_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  pay public.gateway_payments%rowtype;
begin
  if uid is null then raise exception 'LOGIN_REQUIRED'; end if;
  if p_payment_id is null then raise exception 'INVALID_INPUT'; end if;
  select * into pay from public.gateway_payments where id = p_payment_id and user_id = uid;
  if not found then return null; end if;
  return jsonb_build_object(
    'id', pay.id, 'user_id', pay.user_id, 'pack_id', pay.pack_id,
    'client_request_id', pay.client_request_id, 'provider', pay.provider,
    'provider_charge_id', pay.provider_charge_id, 'status', pay.status,
    'amount_thb', pay.amount_thb, 'coins', pay.coins, 'bonus_coins', pay.bonus_coins,
    'currency', pay.currency, 'transaction_id', pay.transaction_id,
    'created_at', pay.created_at, 'completed_at', pay.completed_at
  );
end;
$$;
revoke all on function public.omise_get_my_payment(uuid) from public, anon, authenticated, service_role;
grant execute on function public.omise_get_my_payment(uuid) to authenticated;

-- New rows use provider='stripe' because the table default changed above.
comment on column public.gateway_payments.provider is 'Payment processor for this record; legacy Omise and current Stripe rows are retained.';

