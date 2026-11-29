-- 0066: Pack bonus claim limit (0 = every purchase, N = first N times per user)

alter table public.coin_packs
  add column if not exists bonus_claim_limit integer not null default 0
    check (bonus_claim_limit >= 0 and bonus_claim_limit <= 1000000);

comment on column public.coin_packs.bonus_claim_limit is
  '0 = grant pack bonus every purchase; N = first N purchases per user get bonus';

-- Per-user purchase / bonus claim counters
create table if not exists public.reader_coin_pack_claims (
  user_id uuid not null references public.profiles(id) on delete cascade,
  pack_id uuid not null references public.coin_packs(id) on delete cascade,
  purchase_count integer not null default 0 check (purchase_count >= 0),
  bonus_claim_count integer not null default 0 check (bonus_claim_count >= 0),
  updated_at timestamptz not null default now(),
  primary key (user_id, pack_id)
);

create index if not exists reader_coin_pack_claims_pack_idx
  on public.reader_coin_pack_claims (pack_id);

alter table public.reader_coin_pack_claims enable row level security;

drop policy if exists reader_coin_pack_claims_own_read on public.reader_coin_pack_claims;
create policy reader_coin_pack_claims_own_read on public.reader_coin_pack_claims
  for select to authenticated using (user_id = auth.uid() or public.is_admin('moderator'));

-- Admin list includes new field
create or replace function public.admin_list_coin_packs()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'FORBIDDEN';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', p.id,
      'name', p.name,
      'coins', p.coins,
      'bonus_coins', p.bonus_coins,
      'bonus_claim_limit', p.bonus_claim_limit,
      'amount_thb', p.amount_thb,
      'active', p.active,
      'is_example_data', p.is_example_data
    ) order by p.amount_thb asc, p.name asc)
    from public.coin_packs p
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.admin_list_coin_packs() from public, anon, authenticated, service_role;
grant execute on function public.admin_list_coin_packs() to authenticated;

drop function if exists public.admin_upsert_coin_pack(uuid, text, numeric, numeric, numeric, boolean);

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
  coins numeric(18,2);
  bonus numeric(18,2);
  thb numeric(12,2);
  nm text;
  lim integer;
begin
  if not public.is_admin('superadmin') then
    raise exception 'FORBIDDEN';
  end if;

  nm := trim(coalesce(p_name, ''));
  if length(nm) < 1 or length(nm) > 80 then
    raise exception 'INVALID_NAME';
  end if;

  coins := round(coalesce(p_coins, 0), 2);
  bonus := round(coalesce(p_bonus_coins, 0), 2);
  thb := round(coalesce(p_amount_thb, 0), 2);
  lim := coalesce(p_bonus_claim_limit, 0);

  if coins < 0.01 or coins > 1000000 then
    raise exception 'INVALID_COINS';
  end if;
  if bonus < 0 or bonus > 1000000 then
    raise exception 'INVALID_BONUS';
  end if;
  if thb < 0.01 or thb > 1000000 then
    raise exception 'INVALID_AMOUNT';
  end if;
  if lim < 0 or lim > 1000000 then
    raise exception 'INVALID_BONUS_LIMIT';
  end if;

  if p_id is not null then
    select * into row from public.coin_packs where id = p_id for update;
    if not found then
      raise exception 'NOT_FOUND';
    end if;
    update public.coin_packs
    set name = nm,
        coins = coins,
        bonus_coins = bonus,
        amount_thb = thb,
        active = coalesce(p_active, active),
        bonus_claim_limit = lim,
        is_example_data = false
    where id = p_id
    returning * into row;
  else
    insert into public.coin_packs (
      name, coins, bonus_coins, amount_thb, active, bonus_claim_limit, is_example_data
    ) values (
      nm, coins, bonus, thb, coalesce(p_active, true), lim, false
    )
    returning * into row;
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

-- Reader pack list with bonus eligibility for current user
create or replace function public.list_active_coin_packs()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
begin
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', p.id,
      'name', p.name,
      'coins', p.coins,
      'bonus_coins', p.bonus_coins,
      'bonus_claim_limit', p.bonus_claim_limit,
      'amount_thb', p.amount_thb,
      'active', p.active,
      'is_example_data', p.is_example_data,
      'bonus_claims_used', coalesce(c.bonus_claim_count, 0),
      'bonus_eligible', case
        when coalesce(p.bonus_coins, 0) < 0.01 then false
        when coalesce(p.bonus_claim_limit, 0) = 0 then true
        else coalesce(c.bonus_claim_count, 0) < p.bonus_claim_limit
      end
    ) order by p.amount_thb asc, p.name asc)
    from public.coin_packs p
    left join public.reader_coin_pack_claims c
      on c.pack_id = p.id and uid is not null and c.user_id = uid
    where p.active = true
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.list_active_coin_packs() from public, anon, authenticated, service_role;
grant execute on function public.list_active_coin_packs() to anon, authenticated;

-- Soft mock top-up respects bonus claim limit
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
  ref jsonb;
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

  ref := public.credit_referral_reward(uid, paid, tx);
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
