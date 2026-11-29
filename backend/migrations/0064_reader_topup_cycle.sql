-- 0064: Reader top-up cycle (special deal) + ranks/frames + admin report
-- Spec: backend/docs/reader-topup-cycle.md
-- Cycle bonus ledger rows use kind admin_adjustment + reason prefix «โบนัสหลอดเติม»
-- (avoids ADD VALUE enum + use in same transaction).

-- ── Settings (tunable P5) ───────────────────────────────────────────────────
create table if not exists public.reader_topup_cycle_settings (
  singleton boolean primary key default true check (singleton),
  mid_threshold numeric(18,2) not null default 500 check (mid_threshold > 0),
  mid_bonus numeric(18,2) not null default 5 check (mid_bonus >= 0),
  full_threshold numeric(18,2) not null default 1000 check (full_threshold > mid_threshold),
  full_bonus numeric(18,2) not null default 20 check (full_bonus >= 0),
  near_window numeric(18,2) not null default 100 check (near_window >= 0),
  assumed_pg_fee_thb numeric(18,2) not null default 17,
  assumed_margin_thb numeric(18,2) not null default 58,
  standard_commission_bps integer not null default 1500 check (standard_commission_bps between 0 and 10000),
  updated_at timestamptz not null default now()
);

insert into public.reader_topup_cycle_settings (singleton)
values (true)
on conflict (singleton) do nothing;

alter table public.reader_topup_cycle_settings enable row level security;

drop policy if exists reader_topup_cycle_settings_read on public.reader_topup_cycle_settings;
create policy reader_topup_cycle_settings_read on public.reader_topup_cycle_settings
  for select to authenticated using (true);

-- ── Profile deal + cosmetic frame ──────────────────────────────────────────
alter table public.profiles
  add column if not exists topup_deal text not null default 'special'
    check (topup_deal in ('special', 'standard'));

alter table public.profiles
  add column if not exists comment_frame text
    check (comment_frame is null or comment_frame in ('none', 'bronze', 'silver', 'gold', 'platinum'));

-- Soft-launch: existing users keep special deal (default already special)

-- ── Per-user cycle state ────────────────────────────────────────────────────
create table if not exists public.reader_topup_cycle (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  progress numeric(18,2) not null default 0 check (progress >= 0),
  mid_awarded boolean not null default false,
  lifetime_topup numeric(18,2) not null default 0 check (lifetime_topup >= 0),
  lifetime_bonus_gold numeric(18,2) not null default 0 check (lifetime_bonus_gold >= 0),
  cycles_completed integer not null default 0 check (cycles_completed >= 0),
  updated_at timestamptz not null default now()
);

create index if not exists reader_topup_cycle_lifetime_idx
  on public.reader_topup_cycle (lifetime_topup desc);

alter table public.reader_topup_cycle enable row level security;

drop policy if exists reader_topup_cycle_own_read on public.reader_topup_cycle;
create policy reader_topup_cycle_own_read on public.reader_topup_cycle
  for select to authenticated using (user_id = auth.uid() or public.is_admin('moderator'));

-- Idempotency: one apply per source top-up / grant tx
create table if not exists public.reader_topup_cycle_awards (
  source_tx uuid primary key references public.ledger_transactions(id),
  user_id uuid not null references public.profiles(id) on delete cascade,
  paid_amount numeric(18,2) not null,
  bonus_total numeric(18,2) not null,
  awards jsonb not null default '[]'::jsonb,
  bonus_tx uuid references public.ledger_transactions(id),
  created_at timestamptz not null default now()
);

create index if not exists reader_topup_cycle_awards_user_idx
  on public.reader_topup_cycle_awards (user_id, created_at desc);

alter table public.reader_topup_cycle_awards enable row level security;

drop policy if exists reader_topup_cycle_awards_own_read on public.reader_topup_cycle_awards;
create policy reader_topup_cycle_awards_own_read on public.reader_topup_cycle_awards
  for select to authenticated using (user_id = auth.uid() or public.is_admin('moderator'));

-- ── Rank helper ─────────────────────────────────────────────────────────────
create or replace function public.reader_cosmetic_rank(
  p_lifetime numeric,
  p_cycles integer
)
returns text
language sql
immutable
as $$
  select case
    when coalesce(p_lifetime, 0) >= 10000 or coalesce(p_cycles, 0) >= 10 then 'platinum'
    when coalesce(p_lifetime, 0) >= 5000 or coalesce(p_cycles, 0) >= 5 then 'gold'
    when coalesce(p_lifetime, 0) >= 2000 or coalesce(p_cycles, 0) >= 2 then 'silver'
    when coalesce(p_lifetime, 0) >= 500 or coalesce(p_cycles, 0) >= 1 then 'bronze'
    else 'none'
  end;
$$;

create or replace function public.reader_rank_label(p_rank text)
returns text
language sql
immutable
as $$
  select case p_rank
    when 'platinum' then 'Platinum'
    when 'gold' then 'Gold'
    when 'silver' then 'Silver'
    when 'bronze' then 'Bronze'
    else 'ทั่วไป'
  end;
$$;

-- ── Core apply (security definer; called from grant / future gateway) ───────
create or replace function public.apply_reader_topup_cycle(
  p_user uuid,
  p_paid_amount numeric,
  p_source_tx uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  deal text;
  s record;
  c public.reader_topup_cycle%rowtype;
  paid numeric(18,2);
  remaining numeric(18,2);
  progress numeric(18,2);
  mid_awarded boolean;
  room numeric(18,2);
  add_amt numeric(18,2);
  nxt numeric(18,2);
  bonus_total numeric(18,2) := 0;
  awards jsonb := '[]'::jsonb;
  cycles integer;
  existing public.reader_topup_cycle_awards%rowtype;
  bonus_tx uuid;
  bal numeric;
  rank_id text;
begin
  paid := round(coalesce(p_paid_amount, 0), 2);
  if p_user is null or p_source_tx is null or paid < 0.01 then
    return jsonb_build_object('applied', false, 'bonus_total', 0, 'reason', 'INVALID');
  end if;

  select * into existing
  from public.reader_topup_cycle_awards
  where source_tx = p_source_tx;
  if found then
    return jsonb_build_object(
      'applied', false,
      'replayed', true,
      'bonus_total', existing.bonus_total,
      'awards', existing.awards,
      'bonus_tx', existing.bonus_tx
    );
  end if;

  select coalesce(topup_deal, 'special') into deal
  from public.profiles
  where id = p_user
  for update;
  if not found then
    return jsonb_build_object('applied', false, 'bonus_total', 0, 'reason', 'NO_USER');
  end if;

  if deal <> 'special' then
    insert into public.reader_topup_cycle as rtc (user_id, lifetime_topup, updated_at)
    values (p_user, paid, now())
    on conflict (user_id) do update
      set lifetime_topup = rtc.lifetime_topup + paid,
          updated_at = now();
    insert into public.reader_topup_cycle_awards(
      source_tx, user_id, paid_amount, bonus_total, awards, bonus_tx
    ) values (
      p_source_tx, p_user, paid, 0, '[]'::jsonb, null
    );
    return jsonb_build_object(
      'applied', false,
      'bonus_total', 0,
      'reason', 'STANDARD_DEAL',
      'topup_deal', deal
    );
  end if;

  select * into strict s from public.reader_topup_cycle_settings where singleton;

  insert into public.reader_topup_cycle (user_id)
  values (p_user)
  on conflict (user_id) do nothing;

  select * into c
  from public.reader_topup_cycle
  where user_id = p_user
  for update;

  progress := c.progress;
  mid_awarded := c.mid_awarded;
  cycles := c.cycles_completed;
  remaining := paid;

  while remaining > 0 loop
    room := s.full_threshold - progress;
    add_amt := least(remaining, room);
    nxt := progress + add_amt;

    if not mid_awarded and nxt >= s.mid_threshold then
      bonus_total := bonus_total + s.mid_bonus;
      mid_awarded := true;
      awards := awards || jsonb_build_array(jsonb_build_object('kind', 'mid', 'amount', s.mid_bonus));
    end if;

    if nxt >= s.full_threshold then
      bonus_total := bonus_total + s.full_bonus;
      awards := awards || jsonb_build_array(jsonb_build_object('kind', 'full', 'amount', s.full_bonus));
      cycles := cycles + 1;
      progress := 0;
      mid_awarded := false;
      remaining := remaining - add_amt;
    else
      progress := nxt;
      remaining := remaining - add_amt;
    end if;
  end loop;

  update public.reader_topup_cycle
  set progress = progress,
      mid_awarded = mid_awarded,
      lifetime_topup = lifetime_topup + paid,
      lifetime_bonus_gold = lifetime_bonus_gold + bonus_total,
      cycles_completed = cycles,
      updated_at = now()
  where user_id = p_user;

  rank_id := public.reader_cosmetic_rank(c.lifetime_topup + paid, cycles);
  update public.profiles
  set comment_frame = rank_id
  where id = p_user
    and (comment_frame is distinct from rank_id);

  bonus_tx := null;
  if bonus_total >= 0.01 then
    insert into public.ledger_transactions(kind, actor_id, reason)
    values (
      'admin_adjustment',
      p_user,
      format('โบนัสหลอดเติม +%s (source %s)', bonus_total, p_source_tx)
    )
    returning id into bonus_tx;

    insert into public.coin_ledger(transaction_id, account, user_id, amount)
    values (bonus_tx, 'wallet', p_user, bonus_total);
    insert into public.coin_ledger(transaction_id, account, amount)
    values (bonus_tx, 'adjustment_clearing', -bonus_total);
  end if;

  insert into public.reader_topup_cycle_awards(
    source_tx, user_id, paid_amount, bonus_total, awards, bonus_tx
  ) values (
    p_source_tx, p_user, paid, bonus_total, awards, bonus_tx
  );

  bal := public.wallet_balance(p_user);

  return jsonb_build_object(
    'applied', true,
    'replayed', false,
    'topup_deal', deal,
    'bonus_total', bonus_total,
    'awards', awards,
    'bonus_tx', bonus_tx,
    'progress', progress,
    'mid_awarded', mid_awarded,
    'lifetime_topup', c.lifetime_topup + paid,
    'lifetime_bonus_gold', c.lifetime_bonus_gold + bonus_total,
    'cycles_completed', cycles,
    'rank_id', rank_id,
    'balance', bal
  );
end;
$$;

revoke all on function public.apply_reader_topup_cycle(uuid, numeric, uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.apply_reader_topup_cycle(uuid, numeric, uuid) to service_role;
-- Also callable by authenticated only via other security definer funcs; keep revoked from clients.

-- ── Status for wallet / topup UI ────────────────────────────────────────────
create or replace function public.reader_topup_cycle_status()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  deal text;
  s record;
  c public.reader_topup_cycle%rowtype;
  rank_id text;
  next_at numeric;
  next_amt numeric;
  near_mid boolean;
  near_full boolean;
  frame text;
begin
  if uid is null then
    raise exception 'LOGIN_REQUIRED';
  end if;

  select coalesce(topup_deal, 'special'), comment_frame
  into deal, frame
  from public.profiles where id = uid;

  select * into strict s from public.reader_topup_cycle_settings where singleton;

  select * into c from public.reader_topup_cycle where user_id = uid;
  if not found then
    c.progress := 0;
    c.mid_awarded := false;
    c.lifetime_topup := 0;
    c.lifetime_bonus_gold := 0;
    c.cycles_completed := 0;
  end if;

  rank_id := public.reader_cosmetic_rank(c.lifetime_topup, c.cycles_completed);
  if frame is null then frame := rank_id; end if;

  next_at := null;
  next_amt := null;
  if deal = 'special' then
    if not c.mid_awarded and c.progress < s.mid_threshold then
      next_at := s.mid_threshold - c.progress;
      next_amt := s.mid_bonus;
    else
      next_at := s.full_threshold - c.progress;
      next_amt := s.full_bonus;
    end if;
  end if;

  near_mid := deal = 'special'
    and not c.mid_awarded
    and c.progress >= (s.mid_threshold - s.near_window)
    and c.progress < s.mid_threshold;
  near_full := deal = 'special'
    and c.progress >= (s.full_threshold - s.near_window)
    and c.progress < s.full_threshold;

  return jsonb_build_object(
    'topup_deal', deal,
    'progress', c.progress,
    'mid_awarded', c.mid_awarded,
    'lifetime_topup', c.lifetime_topup,
    'lifetime_bonus_gold', c.lifetime_bonus_gold,
    'cycles_completed', c.cycles_completed,
    'next_bonus_at', next_at,
    'next_bonus_amount', next_amt,
    'near_mid', near_mid,
    'near_full', near_full,
    'rank_id', rank_id,
    'rank_label', public.reader_rank_label(rank_id),
    'comment_frame', frame,
    'settings', jsonb_build_object(
      'mid_threshold', s.mid_threshold,
      'mid_bonus', s.mid_bonus,
      'full_threshold', s.full_threshold,
      'full_bonus', s.full_bonus,
      'near_window', s.near_window,
      'assumed_pg_fee_thb', s.assumed_pg_fee_thb,
      'assumed_margin_thb', s.assumed_margin_thb,
      'standard_commission_bps', s.standard_commission_bps
    )
  );
end;
$$;

revoke all on function public.reader_topup_cycle_status() from public, anon, authenticated, service_role;
grant execute on function public.reader_topup_cycle_status() to authenticated;

-- ── Hook admin_grant_gold ───────────────────────────────────────────────────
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
  cycle jsonb;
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
  cycle := public.apply_reader_topup_cycle(p_user, amount, tx);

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

revoke all on function public.admin_grant_gold(uuid, numeric, text) from public, anon, authenticated, service_role;
grant execute on function public.admin_grant_gold(uuid, numeric, text) to authenticated;

-- ── Admin: set deal ─────────────────────────────────────────────────────────
create or replace function public.admin_set_topup_deal(p_user uuid, p_deal text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_admin('superadmin') then
    raise exception 'FORBIDDEN';
  end if;
  if p_deal is null or p_deal not in ('special', 'standard') then
    raise exception 'INVALID_DEAL';
  end if;
  update public.profiles set topup_deal = p_deal where id = p_user;
  if not found then raise exception 'ACCOUNT_UNAVAILABLE'; end if;
  insert into public.audit_log(actor_id, action, target_table, target_id, after_data)
  values (auth.uid(), 'ADMIN_SET_TOPUP_DEAL', 'profiles', p_user::text, jsonb_build_object('topup_deal', p_deal));
  return jsonb_build_object('user_id', p_user, 'topup_deal', p_deal);
end;
$$;

revoke all on function public.admin_set_topup_deal(uuid, text) from public, anon, authenticated, service_role;
grant execute on function public.admin_set_topup_deal(uuid, text) to authenticated;

-- ── Admin: reset cycle progress (support) ───────────────────────────────────
create or replace function public.admin_reset_topup_cycle(p_user uuid, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_admin('superadmin') then
    raise exception 'FORBIDDEN';
  end if;
  if p_reason is null or length(trim(p_reason)) < 5 then
    raise exception 'INVALID_REASON';
  end if;
  insert into public.reader_topup_cycle (user_id, progress, mid_awarded, updated_at)
  values (p_user, 0, false, now())
  on conflict (user_id) do update
    set progress = 0, mid_awarded = false, updated_at = now();
  insert into public.audit_log(actor_id, action, target_table, target_id, after_data)
  values (
    auth.uid(),
    'ADMIN_RESET_TOPUP_CYCLE',
    'reader_topup_cycle',
    p_user::text,
    jsonb_build_object('reason', trim(p_reason))
  );
  return jsonb_build_object('user_id', p_user, 'progress', 0, 'mid_awarded', false);
end;
$$;

revoke all on function public.admin_reset_topup_cycle(uuid, text) from public, anon, authenticated, service_role;
grant execute on function public.admin_reset_topup_cycle(uuid, text) to authenticated;

-- ── Admin: update tunables ──────────────────────────────────────────────────
create or replace function public.admin_update_topup_cycle_settings(p_patch jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.reader_topup_cycle_settings%rowtype;
begin
  if not public.is_admin('superadmin') then
    raise exception 'FORBIDDEN';
  end if;
  update public.reader_topup_cycle_settings
  set mid_threshold = coalesce((p_patch->>'mid_threshold')::numeric, mid_threshold),
      mid_bonus = coalesce((p_patch->>'mid_bonus')::numeric, mid_bonus),
      full_threshold = coalesce((p_patch->>'full_threshold')::numeric, full_threshold),
      full_bonus = coalesce((p_patch->>'full_bonus')::numeric, full_bonus),
      near_window = coalesce((p_patch->>'near_window')::numeric, near_window),
      assumed_pg_fee_thb = coalesce((p_patch->>'assumed_pg_fee_thb')::numeric, assumed_pg_fee_thb),
      assumed_margin_thb = coalesce((p_patch->>'assumed_margin_thb')::numeric, assumed_margin_thb),
      standard_commission_bps = coalesce((p_patch->>'standard_commission_bps')::integer, standard_commission_bps),
      updated_at = now()
  where singleton
  returning * into s;

  if s.full_threshold <= s.mid_threshold then
    raise exception 'INVALID_THRESHOLDS';
  end if;

  return to_jsonb(s);
end;
$$;

revoke all on function public.admin_update_topup_cycle_settings(jsonb)
  from public, anon, authenticated, service_role;
grant execute on function public.admin_update_topup_cycle_settings(jsonb) to authenticated;

-- ── Admin overview / margin report ──────────────────────────────────────────
create or replace function public.admin_topup_cycle_report()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  s record;
  cycles bigint;
  bonus_sum numeric;
  special_users bigint;
  standard_users bigint;
begin
  if not public.is_admin('moderator') then
    raise exception 'FORBIDDEN';
  end if;
  select * into strict s from public.reader_topup_cycle_settings where singleton;
  select coalesce(sum(cycles_completed), 0), coalesce(sum(lifetime_bonus_gold), 0)
  into cycles, bonus_sum
  from public.reader_topup_cycle;
  select count(*) into special_users from public.profiles where topup_deal = 'special';
  select count(*) into standard_users from public.profiles where topup_deal = 'standard';

  return jsonb_build_object(
    'settings', to_jsonb(s),
    'cycles_completed_total', cycles,
    'lifetime_bonus_gold_total', bonus_sum,
    'special_deal_users', special_users,
    'standard_deal_users', standard_users,
    'assumed_pg_fee_total_thb', cycles * s.assumed_pg_fee_thb,
    'assumed_margin_total_thb', cycles * s.assumed_margin_thb,
    'assumed_bonus_cost_per_cycle', s.mid_bonus + s.full_bonus,
    'standard_commission_bps', s.standard_commission_bps
  );
end;
$$;

revoke all on function public.admin_topup_cycle_report() from public, anon, authenticated, service_role;
grant execute on function public.admin_topup_cycle_report() to authenticated;

create or replace function public.admin_list_topup_cycles(p_limit integer default 100)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  lim integer := least(greatest(coalesce(p_limit, 100), 1), 500);
  rows jsonb;
begin
  if not public.is_admin('moderator') then
    raise exception 'FORBIDDEN';
  end if;
  select coalesce(jsonb_agg(to_jsonb(x) order by x.lifetime_topup desc), '[]'::jsonb)
  into rows
  from (
    select
      c.user_id,
      p.display_name,
      coalesce(u.email, '')::text as email,
      p.topup_deal,
      c.progress,
      c.mid_awarded,
      c.lifetime_topup,
      c.lifetime_bonus_gold,
      c.cycles_completed,
      public.reader_cosmetic_rank(c.lifetime_topup, c.cycles_completed) as rank_id,
      c.updated_at
    from public.reader_topup_cycle c
    join public.profiles p on p.id = c.user_id
    left join auth.users u on u.id = p.id
    order by c.lifetime_topup desc
    limit lim
  ) x;
  return rows;
end;
$$;

revoke all on function public.admin_list_topup_cycles(integer)
  from public, anon, authenticated, service_role;
grant execute on function public.admin_list_topup_cycles(integer) to authenticated;

-- Near-threshold cohort (P5 CRM-lite)
create or replace function public.admin_list_near_topup_threshold(p_kind text default 'any')
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  s record;
  rows jsonb;
begin
  if not public.is_admin('moderator') then
    raise exception 'FORBIDDEN';
  end if;
  select * into strict s from public.reader_topup_cycle_settings where singleton;
  select coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) into rows
  from (
    select
      c.user_id,
      p.display_name,
      coalesce(u.email, '')::text as email,
      c.progress,
      c.mid_awarded,
      case
        when not c.mid_awarded
          and c.progress >= (s.mid_threshold - s.near_window)
          and c.progress < s.mid_threshold then 'near_mid'
        when c.progress >= (s.full_threshold - s.near_window)
          and c.progress < s.full_threshold then 'near_full'
        else null
      end as signal
    from public.reader_topup_cycle c
    join public.profiles p on p.id = c.user_id
    left join auth.users u on u.id = p.id
    where p.topup_deal = 'special'
  ) x
  where x.signal is not null
    and (
      coalesce(p_kind, 'any') = 'any'
      or (p_kind = 'near_mid' and x.signal = 'near_mid')
      or (p_kind = 'near_full' and x.signal = 'near_full')
    );
  return coalesce(rows, '[]'::jsonb);
end;
$$;

revoke all on function public.admin_list_near_topup_threshold(text)
  from public, anon, authenticated, service_role;
grant execute on function public.admin_list_near_topup_threshold(text) to authenticated;
