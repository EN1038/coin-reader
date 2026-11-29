-- Allow 2-decimal Gold/prices everywhere (aligned with coin_ledger numeric(18,2))
begin;

-- ── Columns ───────────────────────────────────────────────────────────────
alter table public.chapters
  alter column coin_price type numeric(18,2) using coin_price::numeric(18,2);

alter table public.works
  alter column price_full_work type numeric(18,2) using price_full_work::numeric(18,2);

alter table public.coin_packs
  alter column coins type numeric(18,2) using coins::numeric(18,2),
  alter column bonus_coins type numeric(18,2) using bonus_coins::numeric(18,2);

alter table public.mock_payments
  alter column coins type numeric(18,2) using coins::numeric(18,2);

alter table public.work_purchases
  alter column coins type numeric(18,2) using coins::numeric(18,2);

alter table public.gold_promo_codes
  alter column gold_per_redeem type numeric(18,2) using gold_per_redeem::numeric(18,2),
  alter column total_gold_limit type numeric(18,2) using total_gold_limit::numeric(18,2),
  alter column gold_redeemed type numeric(18,2) using gold_redeemed::numeric(18,2);

alter table public.gold_promo_redemptions
  alter column gold_amount type numeric(18,2) using gold_amount::numeric(18,2);

alter table public.referral_rewards
  alter column paid_coins type numeric(18,2) using paid_coins::numeric(18,2),
  alter column reward_coins type numeric(18,2) using reward_coins::numeric(18,2);

alter table public.check_ins
  alter column coins type numeric(18,2) using coins::numeric(18,2);

-- ── Drop old integer signatures ────────────────────────────────────────────
drop function if exists public.unlock_chapter(uuid, integer);
drop function if exists public.unlock_work(uuid, integer);
drop function if exists public.tip_writer(uuid, integer);
drop function if exists public.convert_diamond_to_gold(integer);
drop function if exists public.admin_grant_gold(uuid, integer, text);
drop function if exists public.credit_referral_reward(uuid, integer, uuid);

-- ── Referral (decimal paid / reward) ───────────────────────────────────────
create or replace function public.credit_referral_reward(
  p_referee uuid,
  p_paid_coins numeric,
  p_source_tx uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  referrer uuid;
  bps integer;
  reward numeric(18,2);
  tx uuid;
  paid numeric(18,2);
begin
  paid := round(coalesce(p_paid_coins, 0), 2);
  if p_referee is null or paid < 0.01 then
    return jsonb_build_object('credited', false, 'reason', 'skip');
  end if;
  if p_source_tx is null then
    return jsonb_build_object('credited', false, 'reason', 'no_source');
  end if;

  if exists (
    select 1 from public.referral_rewards r where r.source_transaction_id = p_source_tx
  ) then
    return jsonb_build_object('credited', false, 'reason', 'already');
  end if;

  select referred_by into referrer
  from public.referral_codes
  where user_id = p_referee;

  if referrer is null or referrer = p_referee then
    return jsonb_build_object('credited', false, 'reason', 'no_referrer');
  end if;

  select referral_bps into strict bps from public.platform_settings;
  reward := round(paid * bps / 10000.0, 2);
  if reward < 0.01 then
    return jsonb_build_object('credited', false, 'reason', 'zero_reward');
  end if;

  perform 1 from public.profiles where id = referrer and status = 'active' for update;
  if not found then
    return jsonb_build_object('credited', false, 'reason', 'referrer_unavailable');
  end if;

  insert into public.ledger_transactions(kind, actor_id, reason)
  values (
    'referral_reward',
    referrer,
    format('referral %s%% of %s gold (referee %s)', round(bps / 100.0, 1), paid, p_referee)
  )
  returning id into tx;

  insert into public.coin_ledger(transaction_id, account, user_id, amount)
  values (tx, 'wallet', referrer, reward);
  insert into public.coin_ledger(transaction_id, account, amount)
  values (tx, 'promo_clearing', -reward);

  insert into public.referral_rewards(
    referrer_id, referee_id, source_transaction_id, paid_coins, reward_coins, transaction_id
  ) values (
    referrer, p_referee, p_source_tx, paid, reward, tx
  );

  return jsonb_build_object(
    'credited', true,
    'referrer_id', referrer,
    'reward_coins', reward,
    'transaction_id', tx
  );
end;
$$;

revoke all on function public.credit_referral_reward(uuid, numeric, uuid)
  from public, anon, authenticated, service_role;

-- ── Unlock chapter ─────────────────────────────────────────────────────────
create or replace function public.unlock_chapter(p_chapter uuid, p_expected_price numeric)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  u uuid := auth.uid();
  c public.chapters;
  w public.works;
  tx uuid;
  fee_bps integer;
  fee numeric(18,2);
  writer numeric(18,2);
  price numeric(18,2);
  effective_free boolean;
begin
  perform 1 from public.profiles where id = u and status = 'active' for update;
  if not found then raise exception 'LOGIN_REQUIRED'; end if;
  select * into c from public.chapters where id = p_chapter for share;
  if not found then raise exception 'CHAPTER_UNAVAILABLE'; end if;
  select * into w from public.works where id = c.work_id for share;
  if not public.chapter_visible(c.id) then raise exception 'CHAPTER_UNAVAILABLE'; end if;

  select transaction_id into tx from public.unlocks where user_id = u and chapter_id = c.id;
  if found then
    return jsonb_build_object('transaction_id', tx, 'balance', public.wallet_balance(u), 'replayed', true);
  end if;

  price := round(coalesce(c.coin_price, 0), 2);
  effective_free := c.pricing = 'free' or price <= 0;
  if effective_free then
    return jsonb_build_object('free', true, 'balance', public.wallet_balance(u), 'replayed', true);
  end if;

  if coalesce(c.follow_to_read, false)
     and exists (select 1 from public.bookshelf b where b.user_id = u and b.work_id = w.id) then
    return jsonb_build_object('free', true, 'follow', true, 'balance', public.wallet_balance(u), 'replayed', true);
  end if;

  if p_expected_price is null or round(p_expected_price, 2) <> price then
    raise exception 'PRICE_CHANGED';
  end if;
  if public.wallet_balance(u) < price then raise exception 'INSUFFICIENT_COINS'; end if;

  fee_bps := public.author_fee_bps(w.author_id);
  fee := round(price * fee_bps / 10000.0, 2);
  writer := price - fee;

  insert into public.ledger_transactions(kind, actor_id) values ('chapter_unlock', u) returning id into tx;
  insert into public.coin_ledger(transaction_id, account, user_id, amount)
  values (tx, 'wallet', u, -price);
  if writer > 0 then
    insert into public.coin_ledger(transaction_id, account, author_id, amount)
    values (tx, 'writer_payable', w.author_id, writer);
  end if;
  if fee > 0 then
    insert into public.coin_ledger(transaction_id, account, amount)
    values (tx, 'platform_revenue', fee);
  end if;
  insert into public.unlocks(user_id, chapter_id, work_id, transaction_id, source)
  values (u, c.id, w.id, tx, 'chapter');

  perform public.author_record_sale(w.author_id, price);

  return jsonb_build_object(
    'transaction_id', tx,
    'balance', public.wallet_balance(u),
    'replayed', false,
    'fee_bps', fee_bps,
    'writer_credit', writer,
    'platform_fee', fee
  );
end;
$$;

revoke all on function public.unlock_chapter(uuid, numeric) from public, anon, authenticated, service_role;
grant execute on function public.unlock_chapter(uuid, numeric) to authenticated, service_role;

-- ── Unlock work ────────────────────────────────────────────────────────────
create or replace function public.unlock_work(p_work uuid, p_expected_price numeric)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  u uuid := auth.uid();
  w public.works;
  tx uuid;
  fee_bps integer;
  fee numeric(18,2);
  writer numeric(18,2);
  price numeric(18,2);
begin
  perform 1 from public.profiles where id = u and status = 'active' for update;
  if not found then raise exception 'LOGIN_REQUIRED'; end if;
  select * into w from public.works where id = p_work for update;
  if not found or not public.work_visible(p_work) or not w.completed or w.price_full_work is null then
    raise exception 'WORK_UNAVAILABLE';
  end if;
  select transaction_id into tx from public.work_purchases where user_id = u and work_id = p_work;
  if found then
    return jsonb_build_object('transaction_id', tx, 'balance', public.wallet_balance(u), 'replayed', true);
  end if;
  if exists (select 1 from public.unlocks where user_id = u and work_id = p_work) then
    raise exception 'PARTIAL_OWNERSHIP';
  end if;
  if not exists (
    select 1 from public.chapters
    where work_id = p_work and pricing = 'coin' and public.chapter_visible(id)
  ) then
    raise exception 'NO_PAID_CHAPTERS';
  end if;
  if exists (select 1 from public.chapters where work_id = p_work and not public.chapter_visible(id)) then
    raise exception 'WORK_NOT_FINAL';
  end if;

  price := round(w.price_full_work, 2);
  if p_expected_price is null or round(p_expected_price, 2) <> price then
    raise exception 'PRICE_CHANGED';
  end if;
  if public.wallet_balance(u) < price then raise exception 'INSUFFICIENT_COINS'; end if;

  fee_bps := public.author_fee_bps(w.author_id);
  fee := round(price * fee_bps / 10000.0, 2);
  writer := price - fee;

  insert into public.ledger_transactions(kind, actor_id) values ('work_unlock', u) returning id into tx;
  insert into public.coin_ledger(transaction_id, account, user_id, amount)
  values (tx, 'wallet', u, -price);
  if writer > 0 then
    insert into public.coin_ledger(transaction_id, account, author_id, amount)
    values (tx, 'writer_payable', w.author_id, writer);
  end if;
  if fee > 0 then
    insert into public.coin_ledger(transaction_id, account, amount)
    values (tx, 'platform_revenue', fee);
  end if;
  insert into public.work_purchases(user_id, work_id, transaction_id, coins)
  values (u, p_work, tx, price);
  insert into public.unlocks(user_id, chapter_id, work_id, transaction_id, source)
  select u, id, p_work, tx, 'work' from public.chapters where work_id = p_work and pricing = 'coin';

  perform public.author_record_sale(w.author_id, price);

  return jsonb_build_object(
    'transaction_id', tx,
    'balance', public.wallet_balance(u),
    'replayed', false,
    'fee_bps', fee_bps,
    'writer_credit', writer,
    'platform_fee', fee
  );
end;
$$;

revoke all on function public.unlock_work(uuid, numeric) from public, anon, authenticated, service_role;
grant execute on function public.unlock_work(uuid, numeric) to authenticated, service_role;

-- ── Tip ────────────────────────────────────────────────────────────────────
create or replace function public.tip_writer(p_work uuid, p_amount numeric)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  u uuid := auth.uid();
  w public.works;
  fee_bps integer;
  fee numeric(18,2);
  writer numeric(18,2);
  amount numeric(18,2);
  tx uuid;
begin
  if u is null then raise exception 'LOGIN_REQUIRED'; end if;
  amount := round(coalesce(p_amount, 0), 2);
  if amount < 0.01 or amount > 1000000 then
    raise exception 'INVALID_AMOUNT';
  end if;

  perform 1 from public.profiles where id = u and status = 'active' for update;
  if not found then raise exception 'ACCOUNT_UNAVAILABLE'; end if;

  select * into w from public.works where id = p_work and status = 'published';
  if not found then raise exception 'WORK_UNAVAILABLE'; end if;

  if public.wallet_balance(u) < amount then
    raise exception 'INSUFFICIENT_COINS';
  end if;

  fee_bps := public.author_fee_bps(w.author_id);
  fee := round(amount * fee_bps / 10000.0, 2);
  writer := amount - fee;

  insert into public.ledger_transactions(kind, actor_id, reason)
  values ('tip', u, format('tip work %s amount %s', p_work, amount))
  returning id into tx;

  insert into public.coin_ledger(transaction_id, account, user_id, amount)
  values (tx, 'wallet', u, -amount);
  if writer > 0 then
    insert into public.coin_ledger(transaction_id, account, author_id, amount)
    values (tx, 'writer_payable', w.author_id, writer);
  end if;
  if fee > 0 then
    insert into public.coin_ledger(transaction_id, account, amount)
    values (tx, 'platform_revenue', fee);
  end if;

  perform public.author_record_sale(w.author_id, amount);

  return jsonb_build_object(
    'transaction_id', tx,
    'balance', public.wallet_balance(u)
  );
end;
$$;

revoke all on function public.tip_writer(uuid, numeric) from public, anon, authenticated, service_role;
grant execute on function public.tip_writer(uuid, numeric) to authenticated;

-- ── Convert diamond → gold ─────────────────────────────────────────────────
create or replace function public.convert_diamond_to_gold(p_amount numeric)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  a public.authors;
  tx uuid;
  avail numeric;
  gold_bal numeric;
  amount numeric(18,2);
begin
  if auth.uid() is null then raise exception 'LOGIN_REQUIRED'; end if;
  amount := round(coalesce(p_amount, 0), 2);
  if amount < 0.01 or amount > 1000000 then
    raise exception 'INVALID_AMOUNT';
  end if;

  select * into a
  from public.authors
  where user_id = auth.uid() and status = 'approved'
  for update;
  if not found then raise exception 'AUTHOR_UNAVAILABLE'; end if;

  perform 1 from public.profiles where id = auth.uid() and status = 'active' for update;
  if not found then raise exception 'ACCOUNT_UNAVAILABLE'; end if;

  if exists (select 1 from public.works where author_id = a.id and status in ('suspended', 'takedown')) then
    raise exception 'AUTHOR_FUNDS_HELD';
  end if;

  avail := public.writer_available(a.id);
  if amount > avail then
    raise exception 'INSUFFICIENT_DIAMOND';
  end if;

  insert into public.ledger_transactions(kind, actor_id, reason)
  values (
    'admin_adjustment',
    auth.uid(),
    format('convert diamond to gold 1:1 amount %s', amount)
  )
  returning id into tx;

  insert into public.coin_ledger(transaction_id, account, author_id, amount)
  values (tx, 'writer_payable', a.id, -amount);

  insert into public.coin_ledger(transaction_id, account, user_id, amount)
  values (tx, 'wallet', auth.uid(), amount);

  gold_bal := public.wallet_balance(auth.uid());

  return jsonb_build_object(
    'transaction_id', tx,
    'amount', amount,
    'gold_balance', gold_bal,
    'diamond_available', public.writer_available(a.id)
  );
end;
$$;

revoke all on function public.convert_diamond_to_gold(numeric) from public, anon, authenticated, service_role;
grant execute on function public.convert_diamond_to_gold(numeric) to authenticated;

-- ── Admin grant gold ───────────────────────────────────────────────────────
create or replace function public.admin_grant_gold(p_user uuid, p_amount numeric, p_reason text)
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
      'referral', ref
    )
  );

  bal := public.wallet_balance(p_user);
  return jsonb_build_object(
    'transaction_id', tx,
    'user_id', p_user,
    'amount', amount,
    'balance', bal,
    'referral', ref
  );
end;
$$;

revoke all on function public.admin_grant_gold(uuid, numeric, text) from public, anon, authenticated, service_role;
grant execute on function public.admin_grant_gold(uuid, numeric, text) to authenticated;

-- Promo redeem already uses row columns — works after column type change.
-- Ensure next_total is numeric in redeem body:
create or replace function public.redeem_gold_promo_code(p_code text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  u uuid := auth.uid();
  c text := upper(trim(coalesce(p_code, '')));
  row public.gold_promo_codes;
  tx uuid;
  bal numeric;
  next_total numeric(18,2);
begin
  if u is null then raise exception 'UNAUTHORIZED'; end if;
  if length(c) < 2 then raise exception 'INVALID_CODE'; end if;

  select * into row from public.gold_promo_codes where upper(trim(code)) = c for update;
  if not found then raise exception 'CODE_NOT_FOUND'; end if;
  if not row.active then raise exception 'CODE_INACTIVE'; end if;

  next_total := round(row.gold_redeemed + row.gold_per_redeem, 2);
  if next_total > row.total_gold_limit then
    raise exception 'CODE_EXHAUSTED';
  end if;

  if exists (
    select 1 from public.gold_promo_redemptions r
    where r.code_id = row.id and r.user_id = u
  ) then
    raise exception 'ALREADY_REDEEMED';
  end if;

  perform 1 from public.profiles where id = u for update;
  if not found then raise exception 'ACCOUNT_UNAVAILABLE'; end if;

  insert into public.ledger_transactions(kind, actor_id, reason)
  values (
    'admin_adjustment',
    u,
    format('แลกโค้ดแจก Gold · %s · ได้ %s Gold', row.code, row.gold_per_redeem)
  )
  returning id into tx;

  insert into public.coin_ledger(transaction_id, account, user_id, amount)
  values (tx, 'wallet', u, row.gold_per_redeem);
  insert into public.coin_ledger(transaction_id, account, amount)
  values (tx, 'adjustment_clearing', -row.gold_per_redeem);

  insert into public.gold_promo_redemptions(code_id, user_id, gold_amount, transaction_id)
  values (row.id, u, row.gold_per_redeem, tx);

  update public.gold_promo_codes
  set gold_redeemed = next_total,
      updated_at = now(),
      active = case when next_total + row.gold_per_redeem > total_gold_limit then false else active end
  where id = row.id
  returning * into row;

  bal := public.wallet_balance(u);
  return jsonb_build_object(
    'code', row.code,
    'gold', row.gold_per_redeem,
    'transaction_id', tx,
    'balance', bal,
    'gold_redeemed', row.gold_redeemed,
    'total_gold_limit', row.total_gold_limit
  );
end;
$$;

revoke all on function public.redeem_gold_promo_code(text) from public, anon, authenticated, service_role;
grant execute on function public.redeem_gold_promo_code(text) to authenticated;

drop function if exists public.admin_upsert_gold_promo_code(text, text, integer, integer, boolean);

create or replace function public.admin_upsert_gold_promo_code(
  p_code text,
  p_label text,
  p_gold_per_redeem numeric,
  p_total_gold_limit numeric,
  p_active boolean default true
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  c text := upper(trim(coalesce(p_code, '')));
  row public.gold_promo_codes;
  per numeric(18,2);
  lim numeric(18,2);
begin
  if not public.is_admin('superadmin') then
    raise exception 'FORBIDDEN';
  end if;
  if length(c) < 2 or length(c) > 40 then
    raise exception 'INVALID_CODE';
  end if;
  if c !~ '^[A-Z0-9_-]+$' then
    raise exception 'INVALID_CODE_CHARS';
  end if;
  per := round(coalesce(p_gold_per_redeem, 0), 2);
  lim := round(coalesce(p_total_gold_limit, 0), 2);
  if per < 0.01 or per > 1000000 then
    raise exception 'INVALID_GOLD_PER';
  end if;
  if lim < per then
    raise exception 'INVALID_TOTAL_LIMIT';
  end if;

  select * into row from public.gold_promo_codes where upper(trim(code)) = c for update;
  if found then
    if lim < row.gold_redeemed then
      raise exception 'TOTAL_BELOW_REDEEMED';
    end if;
    update public.gold_promo_codes
    set label = coalesce(nullif(trim(p_label), ''), label),
        gold_per_redeem = per,
        total_gold_limit = lim,
        active = coalesce(p_active, active),
        updated_at = now()
    where id = row.id
    returning * into row;
  else
    insert into public.gold_promo_codes(
      code, label, gold_per_redeem, total_gold_limit, active, created_by
    ) values (
      c,
      coalesce(nullif(trim(p_label), ''), c),
      per,
      lim,
      coalesce(p_active, true),
      auth.uid()
    )
    returning * into row;
  end if;

  return jsonb_build_object(
    'id', row.id,
    'code', row.code,
    'label', row.label,
    'gold_per_redeem', row.gold_per_redeem,
    'total_gold_limit', row.total_gold_limit,
    'gold_redeemed', row.gold_redeemed,
    'redeem_count', (row.gold_redeemed / greatest(row.gold_per_redeem, 0.01)),
    'max_redeems', (row.total_gold_limit / greatest(row.gold_per_redeem, 0.01)),
    'active', row.active,
    'created_at', row.created_at,
    'updated_at', row.updated_at
  );
end;
$$;

revoke all on function public.admin_upsert_gold_promo_code(text, text, numeric, numeric, boolean)
  from public, anon, authenticated, service_role;
grant execute on function public.admin_upsert_gold_promo_code(text, text, numeric, numeric, boolean)
  to authenticated;

commit;
