-- Retire check-in Gold · bonus_percent on reader ranks · hold_days + D→G rate
-- · remove hard 200 floor on payouts (use platform/tier settings).

begin;

-- ── 1) Retire check-in rewards ──────────────────────────────────────────────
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
    'daily_coins', 0,
    'month_end_coins', 0,
    'days_in_month', dim,
    'retired', true
  );
end;
$$;

create or replace function public.claim_check_in()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then raise exception 'LOGIN_REQUIRED'; end if;
  raise exception 'CHECKIN_RETIRED';
end;
$$;

-- ── 2) Reader rank bonus % ──────────────────────────────────────────────────
alter table public.reader_rank_defs
  add column if not exists bonus_percent numeric(8,2) not null default 0
  check (bonus_percent >= 0 and bonus_percent <= 100);

update public.reader_rank_defs set bonus_percent = 0 where id = 'none';
update public.reader_rank_defs set bonus_percent = 1 where id = 'bronze';
update public.reader_rank_defs set bonus_percent = 1 where id = 'silver';
update public.reader_rank_defs set bonus_percent = 2 where id = 'gold';
update public.reader_rank_defs set bonus_percent = 3 where id = 'platinum';

create or replace function public.reader_achievement()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  u uuid := auth.uid();
  lifetime numeric := 0;
  cur public.reader_rank_defs%rowtype;
  next_at numeric := null;
begin
  if u is null then raise exception 'UNAUTHORIZED'; end if;

  select coalesce(sum(cl.amount), 0) into lifetime
  from public.coin_ledger cl
  join public.ledger_transactions lt on lt.id = cl.transaction_id
  where cl.user_id = u
    and cl.account = 'wallet'
    and cl.amount > 0
    and lt.kind in ('admin_adjustment', 'mock_topup');

  select * into cur
  from public.reader_rank_defs
  where coalesce(lifetime, 0) >= min_lifetime
  order by sort_order desc
  limit 1;

  if not found then
    select * into cur from public.reader_rank_defs where id = 'none';
  end if;

  select min(min_lifetime) into next_at
  from public.reader_rank_defs
  where min_lifetime > coalesce(lifetime, 0);

  return jsonb_build_object(
    'lifetime_topup', lifetime,
    'tier_id', coalesce(cur.id, 'none'),
    'tier_label', coalesce(cur.label, 'ทั่วไป'),
    'bonus_percent', coalesce(cur.bonus_percent, 0),
    'next_tier_at', next_at
  );
end;
$$;

drop function if exists public.admin_upsert_reader_rank_def(text, text, numeric, integer, text, integer);

create or replace function public.admin_upsert_reader_rank_def(
  p_id text,
  p_label text,
  p_min_lifetime numeric,
  p_min_cycles integer,
  p_frame text default null,
  p_sort_order integer default null,
  p_bonus_percent numeric default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  row public.reader_rank_defs%rowtype;
  refreshed integer := 0;
  bonus numeric;
begin
  if not public.is_admin('superadmin') then
    raise exception 'FORBIDDEN';
  end if;
  if p_id is null or p_id not in ('none', 'bronze', 'silver', 'gold', 'platinum') then
    raise exception 'INVALID_RANK_ID';
  end if;
  if coalesce(trim(p_label), '') = '' then
    raise exception 'LABEL_REQUIRED';
  end if;
  if coalesce(p_min_lifetime, -1) < 0 or coalesce(p_min_cycles, -1) < 0 then
    raise exception 'INVALID_THRESHOLDS';
  end if;
  if p_frame is not null and p_frame not in ('none', 'bronze', 'silver', 'gold', 'platinum') then
    raise exception 'INVALID_FRAME';
  end if;

  select * into row from public.reader_rank_defs where id = p_id;
  if not found then raise exception 'RANK_NOT_FOUND'; end if;
  bonus := coalesce(p_bonus_percent, row.bonus_percent, 0);
  if bonus < 0 or bonus > 100 then raise exception 'INVALID_BONUS_PERCENT'; end if;

  update public.reader_rank_defs
  set label = trim(p_label),
      min_lifetime = round(p_min_lifetime, 2),
      min_cycles = p_min_cycles,
      frame = coalesce(nullif(trim(p_frame), ''), frame, p_id),
      sort_order = coalesce(p_sort_order, sort_order),
      bonus_percent = round(bonus, 2),
      updated_at = now()
  where id = p_id
  returning * into row;

  update public.profiles p
  set comment_frame = public.reader_cosmetic_rank(c.lifetime_topup, c.cycles_completed)
  from public.reader_topup_cycle c
  where c.user_id = p.id;
  get diagnostics refreshed = row_count;

  insert into public.audit_log(actor_id, action, target_table, target_id, after_data)
  values (
    auth.uid(),
    'ADMIN_UPSERT_READER_RANK',
    'reader_rank_defs',
    p_id,
    to_jsonb(row) || jsonb_build_object('refreshed_profiles', refreshed)
  );

  return to_jsonb(row) || jsonb_build_object('refreshed_profiles', refreshed);
end;
$$;

revoke all on function public.admin_upsert_reader_rank_def(
  text, text, numeric, integer, text, integer, numeric
) from public, anon, authenticated, service_role;
grant execute on function public.admin_upsert_reader_rank_def(
  text, text, numeric, integer, text, integer, numeric
) to authenticated;

-- ── 3) Platform tunables: hold_days already exists; add D→G rate ─────────────
alter table public.platform_settings
  add column if not exists diamond_to_gold_rate numeric(18,6) not null default 1
  check (diamond_to_gold_rate > 0 and diamond_to_gold_rate <= 1000);

update public.platform_settings
set diamond_to_gold_rate = coalesce(nullif(diamond_to_gold_rate, 0), 1)
where singleton = true;

-- ── 4) Payout: no hard 200 floor; fee/min/hold/rate from settings ───────────
create or replace function public.request_payout(p_amount numeric, p_bank_document uuid, p_request uuid)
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
  select minimum_payout, coalesce(payout_extra_fee, 20)
    into strict platform_min, extra_fee
  from public.platform_settings
  where singleton = true;

  eff_min := greatest(coalesce(def.payout_min, platform_min), coalesce(platform_min, 1));
  eff_max := coalesce(def.payout_max, 20000);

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

revoke all on function public.request_payout(numeric, uuid, uuid) from public, anon, authenticated, service_role;
grant execute on function public.request_payout(numeric, uuid, uuid) to authenticated;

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
  rate numeric(18,6);
  gold_out numeric(18,2);
begin
  if auth.uid() is null then raise exception 'LOGIN_REQUIRED'; end if;
  amount := round(coalesce(p_amount, 0), 2);
  if amount < 0.01 or amount > 1000000 then
    raise exception 'INVALID_AMOUNT';
  end if;

  select coalesce(diamond_to_gold_rate, 1) into strict rate
  from public.platform_settings where singleton = true;
  if rate is null or rate <= 0 then rate := 1; end if;
  gold_out := round(amount * rate, 2);
  if gold_out < 0.01 then raise exception 'INVALID_AMOUNT'; end if;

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
    format('convert diamond to gold rate %s amount %s → %s gold', rate, amount, gold_out)
  )
  returning id into tx;

  insert into public.coin_ledger(transaction_id, account, author_id, amount)
  values (tx, 'writer_payable', a.id, -amount);

  insert into public.coin_ledger(transaction_id, account, user_id, amount)
  values (tx, 'wallet', auth.uid(), gold_out);

  select coalesce(sum(amount), 0) into gold_bal
  from public.coin_ledger
  where account = 'wallet' and user_id = auth.uid();

  return jsonb_build_object(
    'transaction_id', tx,
    'amount', amount,
    'gold_out', gold_out,
    'rate', rate,
    'gold_balance', gold_bal,
    'diamond_available', public.writer_available(a.id)
  );
end;
$$;

revoke all on function public.convert_diamond_to_gold(numeric) from public, anon, authenticated, service_role;
grant execute on function public.convert_diamond_to_gold(numeric) to authenticated;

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
    coalesce(diamond_to_gold_rate, 1)
  into platform_min, extra_fee, hold, d2g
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
    'diamond_to_gold_rate', d2g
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
    'diamond_to_gold_rate', coalesce(row.diamond_to_gold_rate, 1)
  );
end;
$$;

create or replace function public.admin_update_payout_platform_settings(
  p_minimum_payout numeric default null,
  p_payout_extra_fee numeric default null,
  p_hold_days integer default null,
  p_diamond_to_gold_rate numeric default null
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
begin
  if not public.is_admin('finance') then
    raise exception 'FORBIDDEN';
  end if;

  select * into strict row from public.platform_settings where singleton = true for update;
  min_p := coalesce(p_minimum_payout, row.minimum_payout);
  fee := coalesce(p_payout_extra_fee, row.payout_extra_fee, 20);
  hold := coalesce(p_hold_days, row.hold_days, 0);
  rate := coalesce(p_diamond_to_gold_rate, row.diamond_to_gold_rate, 1);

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

  update public.platform_settings
  set minimum_payout = min_p,
      payout_extra_fee = fee,
      hold_days = hold,
      diamond_to_gold_rate = rate,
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
      'diamond_to_gold_rate', row.diamond_to_gold_rate
    )
  );

  return jsonb_build_object(
    'minimum_payout', row.minimum_payout,
    'payout_extra_fee', coalesce(row.payout_extra_fee, 20),
    'hold_days', coalesce(row.hold_days, 0),
    'diamond_to_gold_rate', coalesce(row.diamond_to_gold_rate, 1)
  );
end;
$$;

-- Drop old 2-arg overload from 0076 if present
drop function if exists public.admin_update_payout_platform_settings(numeric, numeric);

revoke all on function public.admin_get_payout_platform_settings()
  from public, anon, authenticated, service_role;
grant execute on function public.admin_get_payout_platform_settings() to authenticated;

revoke all on function public.admin_update_payout_platform_settings(numeric, numeric, integer, numeric)
  from public, anon, authenticated, service_role;
grant execute on function public.admin_update_payout_platform_settings(numeric, numeric, integer, numeric)
  to authenticated;

notify pgrst, 'reload schema';

commit;
