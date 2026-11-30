-- 0100: TD-FIN-001 — disambiguate apply_reader_topup_cycle locals.
--
-- soft_mock_topup_pack (latest body in 0067) credits the pack, then calls
-- apply_reader_topup_cycle (defined in 0064, not replaced since). On the
-- special/tube deal — the soft-launch default — that function runs:
--
--   update public.reader_topup_cycle
--   set progress = progress,
--       mid_awarded = mid_awarded,
--       ...
--
-- Those PL/pgSQL locals share names with reader_topup_cycle columns. With
-- plpgsql.variable_conflict = error (the default), PostgreSQL raises
-- SQLSTATE 42702: column reference "progress" is ambiguous, and the mock
-- pack top-up rolls back. mid_awarded in the same SET list collides the
-- same way; progress is reported first.
--
-- Locals bonus_total, awards, and bonus_tx also match columns of
-- reader_topup_cycle_awards. INSERT ... VALUES does not put the target
-- columns in scope, so that statement does not raise 42702 today. They are
-- renamed in the same function so a later SELECT/UPDATE cannot trip the
-- same class of bug. JSON keys and bonus math are unchanged.
--
-- soft_mock_topup_pack itself has no progress local and no colliding UPDATE.
-- admin_grant_gold (0067) calls the same cycle function when p_count_cycle
-- is true, so this replacement fixes that path too.
--
-- Naming only. Mid/full thresholds, bonus amounts, lifetime math, rank
-- assignment, ledger kind, and the returned jsonb keys are unchanged.
-- Historical migration 0064 is left as applied history.

begin;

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
  v_progress numeric(18,2);
  v_mid_awarded boolean;
  room numeric(18,2);
  add_amt numeric(18,2);
  nxt numeric(18,2);
  v_bonus_total numeric(18,2) := 0;
  v_awards jsonb := '[]'::jsonb;
  cycles integer;
  existing public.reader_topup_cycle_awards%rowtype;
  v_bonus_tx uuid;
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

  v_progress := c.progress;
  v_mid_awarded := c.mid_awarded;
  cycles := c.cycles_completed;
  remaining := paid;

  while remaining > 0 loop
    room := s.full_threshold - v_progress;
    add_amt := least(remaining, room);
    nxt := v_progress + add_amt;

    if not v_mid_awarded and nxt >= s.mid_threshold then
      v_bonus_total := v_bonus_total + s.mid_bonus;
      v_mid_awarded := true;
      v_awards := v_awards || jsonb_build_array(jsonb_build_object('kind', 'mid', 'amount', s.mid_bonus));
    end if;

    if nxt >= s.full_threshold then
      v_bonus_total := v_bonus_total + s.full_bonus;
      v_awards := v_awards || jsonb_build_array(jsonb_build_object('kind', 'full', 'amount', s.full_bonus));
      cycles := cycles + 1;
      v_progress := 0;
      v_mid_awarded := false;
      remaining := remaining - add_amt;
    else
      v_progress := nxt;
      remaining := remaining - add_amt;
    end if;
  end loop;

  update public.reader_topup_cycle as cyc
  set progress = v_progress,
      mid_awarded = v_mid_awarded,
      lifetime_topup = cyc.lifetime_topup + paid,
      lifetime_bonus_gold = cyc.lifetime_bonus_gold + v_bonus_total,
      cycles_completed = cycles,
      updated_at = now()
  where cyc.user_id = p_user;

  rank_id := public.reader_cosmetic_rank(c.lifetime_topup + paid, cycles);
  update public.profiles
  set comment_frame = rank_id
  where id = p_user
    and (comment_frame is distinct from rank_id);

  v_bonus_tx := null;
  if v_bonus_total >= 0.01 then
    insert into public.ledger_transactions(kind, actor_id, reason)
    values (
      'admin_adjustment',
      p_user,
      format('โบนัสหลอดเติม +%s (source %s)', v_bonus_total, p_source_tx)
    )
    returning id into v_bonus_tx;

    insert into public.coin_ledger(transaction_id, account, user_id, amount)
    values (v_bonus_tx, 'wallet', p_user, v_bonus_total);
    insert into public.coin_ledger(transaction_id, account, amount)
    values (v_bonus_tx, 'adjustment_clearing', -v_bonus_total);
  end if;

  insert into public.reader_topup_cycle_awards(
    source_tx, user_id, paid_amount, bonus_total, awards, bonus_tx
  ) values (
    p_source_tx, p_user, paid, v_bonus_total, v_awards, v_bonus_tx
  );

  bal := public.wallet_balance(p_user);

  return jsonb_build_object(
    'applied', true,
    'replayed', false,
    'topup_deal', deal,
    'bonus_total', v_bonus_total,
    'awards', v_awards,
    'bonus_tx', v_bonus_tx,
    'progress', v_progress,
    'mid_awarded', v_mid_awarded,
    'lifetime_topup', c.lifetime_topup + paid,
    'lifetime_bonus_gold', c.lifetime_bonus_gold + v_bonus_total,
    'cycles_completed', cycles,
    'rank_id', rank_id,
    'balance', bal
  );
end;
$$;

revoke all on function public.apply_reader_topup_cycle(uuid, numeric, uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.apply_reader_topup_cycle(uuid, numeric, uuid) to service_role;

commit;
