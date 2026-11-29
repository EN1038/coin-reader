-- 0067: Retire reader referral + tickets (soft-launch cleanup)
-- Keep historical ledger_transactions.kind = referral_reward / check_in rows.
-- Do not rewrite older migrations.

-- ── Stop referral credits on grant / pack top-up ─────────────────────────────
drop function if exists public.admin_grant_gold(uuid, numeric, text);
drop function if exists public.admin_grant_gold(uuid, numeric, text, boolean);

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
    'cycle_bonus', coalesce((cycle->>'bonus_total')::numeric, 0),
    'cycle', cycle
  );
end;
$$;

revoke all on function public.admin_grant_gold(uuid, numeric, text, boolean)
  from public, anon, authenticated, service_role;
grant execute on function public.admin_grant_gold(uuid, numeric, text, boolean) to authenticated;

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
  grant_bonus numeric(18,2) := 0;
  tx uuid;
  bonus_tx uuid;
  bal numeric;
  cycle jsonb := jsonb_build_object('applied', false, 'bonus_total', 0);
  cycle_bonus numeric(18,2) := 0;
  claims public.reader_coin_pack_claims%rowtype;
  eligible boolean;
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

  insert into public.reader_coin_pack_claims (user_id, pack_id, purchase_count, bonus_claim_count, updated_at)
  values (uid, p_pack, 0, 0, now())
  on conflict (user_id, pack_id) do nothing;

  select * into claims
  from public.reader_coin_pack_claims
  where user_id = uid and pack_id = p_pack
  for update;

  eligible := pack_bonus >= 0.01
    and (
      coalesce(pack.bonus_claim_limit, 0) = 0
      or claims.bonus_claim_count < pack.bonus_claim_limit
    );
  if eligible then
    grant_bonus := pack_bonus;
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

  cycle := public.apply_reader_topup_cycle(uid, paid, tx);
  cycle_bonus := coalesce((cycle->>'bonus_total')::numeric, 0);

  if grant_bonus >= 0.01 then
    insert into public.ledger_transactions(kind, actor_id, reason)
    values (
      'admin_adjustment',
      auth.uid(),
      format('โบนัสแพ็ก CMS «%s» +%s Gold (ไม่นับหลอด)', pack.name, grant_bonus)
    )
    returning id into bonus_tx;

    insert into public.coin_ledger(transaction_id, account, user_id, amount)
    values (bonus_tx, 'wallet', uid, grant_bonus);
    insert into public.coin_ledger(transaction_id, account, amount)
    values (bonus_tx, 'adjustment_clearing', -grant_bonus);
  end if;

  update public.reader_coin_pack_claims
  set purchase_count = purchase_count + 1,
      bonus_claim_count = bonus_claim_count + case when grant_bonus >= 0.01 then 1 else 0 end,
      updated_at = now()
  where user_id = uid and pack_id = p_pack;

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
      'pack_bonus_granted', grant_bonus,
      'bonus_claim_limit', pack.bonus_claim_limit,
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
    'coins_added', paid + grant_bonus + cycle_bonus,
    'paid_coins', paid,
    'pack_bonus', grant_bonus,
    'pack_bonus_skipped', pack_bonus >= 0.01 and grant_bonus < 0.01,
    'cycle_bonus', cycle_bonus,
    'balance', bal,
    'replayed', false
  );
end;
$$;

revoke all on function public.soft_mock_topup_pack(uuid, uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.soft_mock_topup_pack(uuid, uuid) to authenticated;

-- ── Drop referral RPCs + tables ─────────────────────────────────────────────
drop function if exists public.credit_referral_reward(uuid, numeric, uuid);
drop function if exists public.credit_referral_reward(uuid, integer, uuid);
drop function if exists public.ensure_referral_code();
drop function if exists public.apply_referral_code(text);
drop function if exists public.my_referral_info();

drop table if exists public.referral_rewards cascade;
drop table if exists public.referral_codes cascade;

alter table public.platform_settings
  drop column if exists referral_bps;

-- ── Check-in without tickets ────────────────────────────────────────────────
create or replace function public.check_in_calendar()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  u uuid := auth.uid();
  today date := (timezone('Asia/Bangkok', now()))::date;
  y text := to_char(today, 'YYYY');
  m text := to_char(today, 'MM');
  prefix text := y || '-' || m;
  claimed text[];
  dim integer;
begin
  if u is null then raise exception 'LOGIN_REQUIRED'; end if;
  select coalesce(array_agg(to_char(claim_date, 'YYYY-MM-DD') order by claim_date), '{}')
    into claimed
  from public.check_ins
  where user_id = u and to_char(claim_date, 'YYYY-MM') = prefix;

  dim := extract(day from (date_trunc('month', today) + interval '1 month - 1 day'))::int;

  return jsonb_build_object(
    'month', prefix,
    'today', to_char(today, 'YYYY-MM-DD'),
    'claimed', to_jsonb(claimed),
    'claimed_today', exists (
      select 1 from public.check_ins c where c.user_id = u and c.claim_date = today
    ),
    'daily_coins', 2,
    'month_end_coins', 30,
    'days_in_month', dim
  );
end;
$$;

create or replace function public.claim_check_in()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  u uuid := auth.uid();
  today date := (timezone('Asia/Bangkok', now()))::date;
  d integer := extract(day from today)::int;
  dim integer;
  coins integer;
  month_end boolean;
  tx uuid;
  bal numeric;
begin
  if u is null then raise exception 'LOGIN_REQUIRED'; end if;
  perform 1 from public.profiles where id = u and status = 'active' for update;
  if not found then raise exception 'ACCOUNT_UNAVAILABLE'; end if;

  if exists (select 1 from public.check_ins where user_id = u and claim_date = today) then
    return jsonb_build_object(
      'already', true,
      'coins', 0,
      'balance', public.wallet_balance(u),
      'month_end', false,
      'today', to_char(today, 'YYYY-MM-DD')
    );
  end if;

  dim := extract(day from (date_trunc('month', today) + interval '1 month - 1 day'))::int;
  month_end := (d = dim);
  if month_end then
    coins := 30;
  elsif d % 7 = 0 then
    coins := 5;
  else
    coins := 2;
  end if;

  insert into public.ledger_transactions(kind, actor_id, reason)
  values ('check_in', u, format('check-in %s +%s gold', to_char(today, 'YYYY-MM-DD'), coins))
  returning id into tx;

  insert into public.coin_ledger(transaction_id, account, user_id, amount)
  values (tx, 'wallet', u, coins);
  insert into public.coin_ledger(transaction_id, account, amount)
  values (tx, 'promo_clearing', -coins);

  insert into public.check_ins(user_id, claim_date, coins, transaction_id)
  values (u, today, coins, tx);

  bal := public.wallet_balance(u);
  return jsonb_build_object(
    'already', false,
    'coins', coins,
    'balance', bal,
    'month_end', month_end,
    'today', to_char(today, 'YYYY-MM-DD')
  );
end;
$$;

revoke all on function public.check_in_calendar() from public, anon, authenticated, service_role;
revoke all on function public.claim_check_in() from public, anon, authenticated, service_role;
grant execute on function public.check_in_calendar() to authenticated;
grant execute on function public.claim_check_in() to authenticated;

-- Drop tickets column after claim_check_in no longer writes it
alter table public.check_ins drop column if exists tickets;

-- ── Drop ticket ledger ──────────────────────────────────────────────────────
drop trigger if exists ticket_nonnegative on public.ticket_ledger;
drop trigger if exists ticket_ledger_immutable on public.ticket_ledger;
drop trigger if exists ticket_ledger_no_truncate on public.ticket_ledger;
drop function if exists public.reject_negative_tickets();
drop table if exists public.ticket_ledger cascade;
