-- 0065: Soft-launch mock top-up from CMS coin_packs + optional cycle skip on grant

-- admin_grant_gold: optional p_count_cycle (default true) so pack bonus can credit without tube
drop function if exists public.admin_grant_gold(uuid, numeric, text);

create or replace function public.admin_grant_gold(
  p_user uuid,
  p_amount numeric,
  p_reason text,
  p_count_cycle boolean default true
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  tx uuid;
  bal numeric;
  ref jsonb;
  amount numeric(18,2);
  cycle jsonb := jsonb_build_object('applied', false, 'bonus_total', 0);
begin
  if not public.is_admin('superadmin') then
    raise exception 'FORBIDDEN';
  end if;
  amount := round(coalesce(p_amount, 0), 2);
  if p_user is null or amount < 0.01 or amount > 1000000 then
    raise exception 'INVALID_AMOUNT';
  end if;
  if p_reason is null or length(trim(p_reason)) not between 10 and 1000 then
    raise exception 'INVALID_REASON';
  end if;

  perform 1 from public.profiles where id = p_user for update;
  if not found then
    raise exception 'ACCOUNT_UNAVAILABLE';
  end if;

  insert into public.ledger_transactions(kind, actor_id, reason)
  values ('admin_adjustment', auth.uid(), trim(p_reason))
  returning id into tx;

  insert into public.coin_ledger(transaction_id, account, user_id, amount)
  values (tx, 'wallet', p_user, amount);
  insert into public.coin_ledger(transaction_id, account, amount)
  values (tx, 'adjustment_clearing', -amount);

  ref := public.credit_referral_reward(p_user, amount, tx);

  if coalesce(p_count_cycle, true) then
    cycle := public.apply_reader_topup_cycle(p_user, amount, tx);
  end if;

  insert into public.audit_log(actor_id, action, target_table, target_id, after_data)
  values (
    auth.uid(),
    'ADMIN_GRANT_GOLD',
    'profiles',
    p_user::text,
    jsonb_build_object(
      'transaction_id', tx,
      'amount', amount,
      'reason', trim(p_reason),
      'referral', ref,
      'count_cycle', coalesce(p_count_cycle, true),
      'cycle', cycle
    )
  );

  bal := public.wallet_balance(p_user);
  return jsonb_build_object(
    'transaction_id', tx,
    'user_id', p_user,
    'amount', amount,
    'balance', bal,
    'referral', ref,
    'cycle_bonus', coalesce((cycle->>'bonus_total')::numeric, 0),
    'cycle', cycle
  );
end;
$$;

revoke all on function public.admin_grant_gold(uuid, numeric, text, boolean)
  from public, anon, authenticated, service_role;
grant execute on function public.admin_grant_gold(uuid, numeric, text, boolean) to authenticated;

-- Soft-launch: superadmin mocks a CMS pack top-up for themselves (or any user via admin UI later)
create or replace function public.soft_mock_topup_pack(p_pack uuid, p_user uuid default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := coalesce(p_user, auth.uid());
  pack public.coin_packs%rowtype;
  paid numeric(18,2);
  pack_bonus numeric(18,2);
  tx uuid;
  bonus_tx uuid;
  bal numeric;
  ref jsonb;
  cycle jsonb := jsonb_build_object('applied', false, 'bonus_total', 0);
  cycle_bonus numeric(18,2) := 0;
begin
  if not public.is_admin('superadmin') then
    raise exception 'FORBIDDEN';
  end if;
  if uid is null then
    raise exception 'LOGIN_REQUIRED';
  end if;
  if p_pack is null then
    raise exception 'INVALID_PACK';
  end if;

  select * into pack
  from public.coin_packs
  where id = p_pack and active = true;
  if not found then
    raise exception 'PACK_NOT_FOUND';
  end if;

  paid := round(coalesce(pack.coins, 0), 2);
  pack_bonus := round(coalesce(pack.bonus_coins, 0), 2);
  if paid < 0.01 then
    raise exception 'INVALID_PACK';
  end if;

  perform 1 from public.profiles where id = uid for update;
  if not found then
    raise exception 'ACCOUNT_UNAVAILABLE';
  end if;

  insert into public.ledger_transactions(kind, actor_id, reason)
  values (
    'admin_adjustment',
    auth.uid(),
    format('จำลองเติมแพ็ก CMS «%s» %s Gold', pack.name, paid)
  )
  returning id into tx;

  insert into public.coin_ledger(transaction_id, account, user_id, amount)
  values (tx, 'wallet', uid, paid);
  insert into public.coin_ledger(transaction_id, account, amount)
  values (tx, 'adjustment_clearing', -paid);

  ref := public.credit_referral_reward(uid, paid, tx);
  cycle := public.apply_reader_topup_cycle(uid, paid, tx);
  cycle_bonus := coalesce((cycle->>'bonus_total')::numeric, 0);

  if pack_bonus >= 0.01 then
    insert into public.ledger_transactions(kind, actor_id, reason)
    values (
      'admin_adjustment',
      auth.uid(),
      format('โบนัสแพ็ก CMS «%s» +%s Gold (ไม่นับหลอด)', pack.name, pack_bonus)
    )
    returning id into bonus_tx;

    insert into public.coin_ledger(transaction_id, account, user_id, amount)
    values (bonus_tx, 'wallet', uid, pack_bonus);
    insert into public.coin_ledger(transaction_id, account, amount)
    values (bonus_tx, 'adjustment_clearing', -pack_bonus);
  end if;

  insert into public.audit_log(actor_id, action, target_table, target_id, after_data)
  values (
    auth.uid(),
    'SOFT_MOCK_TOPUP_PACK',
    'coin_packs',
    p_pack::text,
    jsonb_build_object(
      'user_id', uid,
      'pack_id', p_pack,
      'pack_name', pack.name,
      'paid', paid,
      'pack_bonus', pack_bonus,
      'cycle_bonus', cycle_bonus,
      'transaction_id', tx,
      'bonus_tx', bonus_tx,
      'cycle', cycle
    )
  );

  bal := public.wallet_balance(uid);
  return jsonb_build_object(
    'transaction_id', tx,
    'user_id', uid,
    'pack_id', p_pack,
    'pack_name', pack.name,
    'coins_added', paid + pack_bonus + cycle_bonus,
    'paid_coins', paid,
    'pack_bonus', pack_bonus,
    'cycle_bonus', cycle_bonus,
    'balance', bal,
    'replayed', false
  );
end;
$$;

revoke all on function public.soft_mock_topup_pack(uuid, uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.soft_mock_topup_pack(uuid, uuid) to authenticated;
