// TD-FIN-001: soft_mock_topup_pack fails because apply_reader_topup_cycle
// assigns progress = progress (and mid_awarded, bonus_total, awards, bonus_tx)
// where those PL/pgSQL names also exist as table columns.
// Runs on PGlite. Not a live Supabase test.
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

const root = fileURLToPath(new URL('..', import.meta.url));
const read = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8');
const sql0064 = readFileSync(`${root}/migrations/0064_reader_topup_cycle.sql`, 'utf8');
const sql0067 = readFileSync(`${root}/migrations/0067_retire_referral_and_tickets.sql`, 'utf8');
const sql0100 = read('../migrations/0100_fix_topup_cycle_progress_ambiguity.sql');

const admin = '20000000-0000-4000-8000-0000000000a1';
const reader = '20000000-0000-4000-8000-0000000000b1';
const standard = '20000000-0000-4000-8000-0000000000b2';
const multi = '20000000-0000-4000-8000-0000000000b3';
const pack600 = '10000000-0000-4000-8000-000000000601';
const pack500 = '10000000-0000-4000-8000-000000000501';

let passed = 0;
const ok = (cond, label) => {
  assert.ok(cond, label);
  console.log(`PASS ${++passed}: ${label}`);
};

function extractFunction(sql, name) {
  const marker = `create or replace function public.${name}`;
  const start = sql.indexOf(marker);
  if (start < 0) throw new Error(`missing ${name}`);
  const open = sql.indexOf('$$', start);
  const close = sql.indexOf('$$;', open + 2);
  if (open < 0 || close < 0) throw new Error(`unterminated ${name}`);
  let end = close + 3;
  const tail = sql.slice(end);
  const stop = tail.search(/\n-- ──/);
  if (stop >= 0) end += stop;
  return sql.slice(start, end);
}

function num(v) {
  return Number(v);
}

function asObj(v) {
  return typeof v === 'string' ? JSON.parse(v) : v;
}

async function fails(db, sql, pattern, label, params = []) {
  try {
    await db.query(sql, params);
    assert.fail(`expected rejection: ${label}`);
  } catch (e) {
    if (e.code === 'ERR_ASSERTION') throw e;
    assert.match(e.message, pattern, `${label}: ${e.message}`);
    ok(true, label);
    return e.message;
  }
}

const db = new PGlite();
try {
  ok(sql0064.includes('set progress = progress'), '0064 still contains the historical ambiguous assignment');
  ok(!sql0064.includes('v_progress'), '0064 was not rewritten with the 0100 local names');
  ok(!sql0067.includes('progress'), 'latest soft_mock_topup_pack body does not reference progress');
  ok(sql0067.includes('apply_reader_topup_cycle(uid, paid, tx)'), '0067 mock top-up calls apply_reader_topup_cycle');
  ok(sql0100.includes('set progress = v_progress'), '0100 assigns the cycle column from v_progress');
  ok(!/^\s*set progress = progress\b/m.test(sql0100), '0100 does not repeat the ambiguous SET progress = progress statement');
  ok(sql0100.includes('mid_awarded = v_mid_awarded'), '0100 assigns mid_awarded from v_mid_awarded');
  ok(sql0100.includes('v_bonus_total, v_awards, v_bonus_tx'), '0100 inserts awards from renamed locals');
  ok(/^begin;$/m.test(sql0100) && /^commit;$/m.test(sql0100), '0100 is a transactional additive migration');

  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role;
    create schema auth;
    create table auth.users(id uuid primary key);
    create function auth.uid() returns uuid language sql stable as $$
      select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
    $$;
    grant usage on schema auth to anon, authenticated, service_role;
    grant execute on function auth.uid() to anon, authenticated, service_role;

    create type public.account_kind as enum ('wallet','clearing','writer_payable','platform_revenue','adjustment_clearing','payout_clearing');
    create type public.transaction_kind as enum ('mock_topup','chapter_unlock','work_unlock','admin_adjustment','mock_payout');

    create table public.profiles (
      id uuid primary key references auth.users(id),
      display_name text not null default '',
      status text not null default 'active',
      topup_deal text not null default 'special' check (topup_deal in ('special', 'standard')),
      comment_frame text check (comment_frame is null or comment_frame in ('none', 'bronze', 'silver', 'gold', 'platinum'))
    );
    create table public.app_admins (
      user_id uuid primary key references public.profiles(id),
      role text not null check (role in ('moderator','finance','superadmin'))
    );
    create function public.is_admin(p_role text default null) returns boolean
    language sql stable security definer set search_path = '' as $$
      select exists(
        select 1 from public.app_admins a
        where a.user_id = auth.uid()
          and (p_role is null or a.role = p_role or a.role = 'superadmin')
      );
    $$;
    create table public.ledger_transactions (
      id uuid primary key default gen_random_uuid(),
      kind public.transaction_kind not null,
      actor_id uuid references public.profiles(id),
      reason text,
      created_at timestamptz not null default now(),
      creation_xid xid8 not null default pg_current_xact_id(),
      check (kind <> 'admin_adjustment' or (reason is not null and length(trim(reason)) between 10 and 1000))
    );
    create table public.coin_ledger (
      id bigint generated always as identity primary key,
      transaction_id uuid not null references public.ledger_transactions(id),
      account public.account_kind not null,
      user_id uuid references public.profiles(id),
      amount numeric(18,2) not null check (amount <> 0),
      created_at timestamptz not null default now(),
      check (
        (account = 'wallet' and user_id is not null and amount = trunc(amount))
        or (account not in ('wallet') and user_id is null)
      )
    );
    create function public.wallet_balance(p_user uuid) returns numeric
    language sql stable security definer set search_path = '' as $$
      select coalesce(sum(amount), 0) from public.coin_ledger
      where account = 'wallet' and user_id = p_user;
    $$;
    create function public.check_balanced() returns trigger
    language plpgsql security definer set search_path = '' as $$
    declare n bigint; s numeric; k uuid;
    begin
      if tg_table_name = 'ledger_transactions' then k := new.id; else k := new.transaction_id; end if;
      select count(*), coalesce(sum(amount), 0) into n, s from public.coin_ledger where transaction_id = k;
      if n < 2 or s <> 0 then raise exception 'UNBALANCED_TRANSACTION' using errcode = '23514'; end if;
      return null;
    end $$;
    create constraint trigger transaction_balanced
      after insert on public.ledger_transactions
      deferrable initially deferred
      for each row execute function public.check_balanced();
    create constraint trigger entries_balanced
      after insert on public.coin_ledger
      deferrable initially deferred
      for each row execute function public.check_balanced();
    create function public.check_ledger_insert() returns trigger
    language plpgsql security definer set search_path = '' as $$
    declare b numeric;
    begin
      if not exists (
        select 1 from public.ledger_transactions
        where id = new.transaction_id and creation_xid = pg_current_xact_id()
      ) then
        raise exception 'TRANSACTION_SEALED' using errcode = '23514';
      end if;
      if new.account = 'wallet' then
        b := public.wallet_balance(new.user_id) + new.amount;
        if b < 0 then raise exception 'INSUFFICIENT_COINS' using errcode = 'P0001'; end if;
      end if;
      return new;
    end $$;
    create trigger ledger_insert_guard
      before insert on public.coin_ledger
      for each row execute function public.check_ledger_insert();

    create table public.reader_topup_cycle_settings (
      singleton boolean primary key default true check (singleton),
      mid_threshold numeric(18,2) not null default 500,
      mid_bonus numeric(18,2) not null default 5,
      full_threshold numeric(18,2) not null default 1000,
      full_bonus numeric(18,2) not null default 20,
      near_window numeric(18,2) not null default 100
    );
    insert into public.reader_topup_cycle_settings (singleton) values (true);
    create table public.reader_topup_cycle (
      user_id uuid primary key references public.profiles(id),
      progress numeric(18,2) not null default 0,
      mid_awarded boolean not null default false,
      lifetime_topup numeric(18,2) not null default 0,
      lifetime_bonus_gold numeric(18,2) not null default 0,
      cycles_completed integer not null default 0,
      updated_at timestamptz not null default now()
    );
    create table public.reader_topup_cycle_awards (
      source_tx uuid primary key references public.ledger_transactions(id),
      user_id uuid not null references public.profiles(id),
      paid_amount numeric(18,2) not null,
      bonus_total numeric(18,2) not null,
      awards jsonb not null default '[]'::jsonb,
      bonus_tx uuid references public.ledger_transactions(id),
      created_at timestamptz not null default now()
    );
    create function public.reader_cosmetic_rank(p_lifetime numeric, p_cycles integer)
    returns text language sql immutable as $$
      select case
        when coalesce(p_lifetime, 0) >= 10000 or coalesce(p_cycles, 0) >= 10 then 'platinum'
        when coalesce(p_lifetime, 0) >= 5000 or coalesce(p_cycles, 0) >= 5 then 'gold'
        when coalesce(p_lifetime, 0) >= 2000 or coalesce(p_cycles, 0) >= 2 then 'silver'
        when coalesce(p_lifetime, 0) >= 500 or coalesce(p_cycles, 0) >= 1 then 'bronze'
        else 'none'
      end;
    $$;
    create table public.coin_packs (
      id uuid primary key,
      name text not null,
      coins numeric(18,2) not null,
      bonus_coins numeric(18,2) not null default 0,
      bonus_claim_limit integer not null default 0,
      amount_thb numeric(12,2) not null,
      active boolean not null default true
    );
    create table public.reader_coin_pack_claims (
      user_id uuid not null references public.profiles(id),
      pack_id uuid not null references public.coin_packs(id),
      purchase_count integer not null default 0,
      bonus_claim_count integer not null default 0,
      updated_at timestamptz not null default now(),
      primary key (user_id, pack_id)
    );
    create table public.audit_log (
      id bigint generated always as identity primary key,
      actor_id uuid,
      action text not null,
      target_table text not null,
      target_id text,
      before_data jsonb,
      after_data jsonb,
      created_at timestamptz not null default now()
    );

    insert into auth.users values ('${admin}'), ('${reader}'), ('${standard}'), ('${multi}');
    insert into public.profiles (id, display_name) values
      ('${admin}', 'admin'), ('${reader}', 'reader'), ('${standard}', 'standard'), ('${multi}', 'multi');
    update public.profiles set topup_deal = 'standard' where id = '${standard}';
    insert into public.app_admins values ('${admin}', 'superadmin');
    insert into public.coin_packs (id, name, coins, bonus_coins, bonus_claim_limit, amount_thb)
    values
      ('${pack600}', '600', 600, 10, 0, 600),
      ('${pack500}', '500', 500, 0, 0, 500);
  `);
  ok(true, 'fixture schema for the top-up cycle executes');

  await db.exec(extractFunction(sql0064, 'apply_reader_topup_cycle'));
  await db.exec(extractFunction(sql0067, 'soft_mock_topup_pack'));
  ok(true, 'historical apply_reader_topup_cycle and soft_mock_topup_pack install');

  await db.exec(`
    create function public.td_fin_001_progress_probe() returns void
    language plpgsql as $$
    declare progress numeric := 12; mid_awarded boolean := true;
    begin
      update public.reader_topup_cycle
      set progress = progress, mid_awarded = mid_awarded
      where user_id = '${reader}';
    end $$;

    create function public.td_fin_001_mid_probe() returns void
    language plpgsql as $$
    declare mid_awarded boolean := true;
    begin
      update public.reader_topup_cycle
      set mid_awarded = mid_awarded
      where user_id = '${reader}';
    end $$;

    create function public.td_fin_001_award_probe() returns numeric
    language plpgsql as $$
    declare
      bonus_total numeric := 5;
      awards jsonb := '[]'::jsonb;
      bonus_tx uuid := null;
      tx uuid;
    begin
      insert into public.ledger_transactions(kind, actor_id, reason)
      values ('admin_adjustment', '${reader}', 'td-fin-001 award name probe')
      returning id into tx;
      insert into public.coin_ledger(transaction_id, account, user_id, amount)
      values (tx, 'wallet', '${reader}', 1), (tx, 'adjustment_clearing', null, -1);
      insert into public.reader_topup_cycle_awards(
        source_tx, user_id, paid_amount, bonus_total, awards, bonus_tx
      ) values (
        tx, '${reader}', 1, bonus_total, awards, bonus_tx
      );
      return bonus_total;
    end $$;
  `);

  await db.exec(`select set_config('request.jwt.claim.sub', '${admin}', false); set role authenticated;`);
  const progressErr = await fails(
    db,
    `select public.soft_mock_topup_pack($1::uuid, $2::uuid)`,
    /column reference "progress" is ambiguous/,
    'soft_mock_topup_pack reproduces TD-FIN-001 before 0100',
    [pack600, reader],
  );
  console.log(`REPRO: ${progressErr.split('\n')[0]}`);
  await db.exec('reset role');

  const balAfterFail = num((await db.query(`select public.wallet_balance($1::uuid) b`, [reader])).rows[0].b);
  ok(balAfterFail === 0, 'failed mock top-up rolls back and leaves the wallet at 0');

  await fails(
    db,
    `select public.td_fin_001_progress_probe()`,
    /column reference "progress" is ambiguous/,
    'SET progress = progress is ambiguous against reader_topup_cycle.progress',
  );
  await fails(
    db,
    `select public.td_fin_001_mid_probe()`,
    /column reference "mid_awarded" is ambiguous/,
    'SET mid_awarded = mid_awarded is the same collision',
  );
  const awardProbe = num((await db.query(`select public.td_fin_001_award_probe() n`)).rows[0].n);
  ok(awardProbe === 5, 'INSERT VALUES locals named bonus_total/awards/bonus_tx are not ambiguous; 0100 still renames them');
  await db.query(`delete from public.reader_topup_cycle_awards where user_id = $1`, [reader]);
  await db.query(`delete from public.coin_ledger where user_id = $1 or transaction_id in (select id from public.ledger_transactions where actor_id = $1)`, [reader]);
  await db.query(`delete from public.ledger_transactions where actor_id = $1`, [reader]);

  await db.exec(sql0100);
  const def = (await db.query(`select pg_get_functiondef('public.apply_reader_topup_cycle(uuid,numeric,uuid)'::regprocedure) d`)).rows[0].d;
  ok(def.includes('v_progress') && !/progress\s*=\s*progress/.test(def), 'installed function no longer assigns progress = progress');
  ok(def.includes('v_bonus_total') && def.includes('v_awards') && def.includes('v_bonus_tx'), 'installed function renamed the awards-insert locals');

  await db.exec(`select set_config('request.jwt.claim.sub', '${admin}', false); set role authenticated;`);
  const first = asObj((await db.query(
    `select public.soft_mock_topup_pack($1::uuid, $2::uuid) j`,
    [pack600, reader],
  )).rows[0].j);
  ok(num(first.balance) === 615, `mock pack 600 + pack bonus 10 + mid bonus 5 credits 615 (got ${first.balance})`);
  ok(num(first.paid_coins) === 600 && num(first.pack_bonus) === 10 && num(first.cycle_bonus) === 5, 'mock top-up splits paid, pack bonus, and cycle bonus');
  ok(first.replayed === false, 'first mock top-up is not a replay');
  await db.exec('reset role');

  const cycle = (await db.query(`select * from public.reader_topup_cycle where user_id = $1`, [reader])).rows[0];
  ok(num(cycle.progress) === 600, `cycle progress is 600 after a 600 top-up (got ${cycle.progress})`);
  ok(cycle.mid_awarded === true, 'mid bonus is marked awarded at the 500 threshold');
  ok(num(cycle.lifetime_topup) === 600, 'lifetime top-up counts paid coins only');
  ok(num(cycle.lifetime_bonus_gold) === 5, 'lifetime bonus gold is the mid bonus only');
  ok(num(cycle.cycles_completed) === 0, 'a 600 top-up does not complete the 1000 tube');
  const frame = (await db.query(`select comment_frame from public.profiles where id = $1`, [reader])).rows[0].comment_frame;
  ok(frame === 'bronze', `comment frame follows the unchanged rank helper (got ${frame})`);

  await db.exec(`set role authenticated`);
  const second = asObj((await db.query(
    `select public.soft_mock_topup_pack($1::uuid, $2::uuid) j`,
    [pack500, reader],
  )).rows[0].j);
  ok(num(second.cycle_bonus) === 20 && num(second.pack_bonus) === 0, 'the next 500 completes the tube for +20 and grants no pack bonus');
  ok(num(second.balance) === 1135, `balance is 1135 after 600+10+5+500+20 (got ${second.balance})`);
  await db.exec('reset role');
  const cycle2 = (await db.query(`select * from public.reader_topup_cycle where user_id = $1`, [reader])).rows[0];
  ok(num(cycle2.progress) === 100 && cycle2.mid_awarded === false && num(cycle2.cycles_completed) === 1, 'overflow past 1000 resets progress to 100 and clears mid');
  ok(num(cycle2.lifetime_topup) === 1100 && num(cycle2.lifetime_bonus_gold) === 25, 'lifetime counters accumulate paid coins and both bonuses');

  const unbalanced = (await db.query(`
    select count(*)::int n from (
      select transaction_id from public.coin_ledger
      group by transaction_id
      having sum(amount) <> 0 or count(*) < 2
    ) x
  `)).rows[0].n;
  ok(num(unbalanced) === 0, 'every ledger transaction still balances');

  async function sourceTx(userId, amount, reason) {
    const id = (await db.query(`
      with tx as (
        insert into public.ledger_transactions(kind, actor_id, reason)
        values ('admin_adjustment', $1, $2)
        returning id
      )
      insert into public.coin_ledger(transaction_id, account, user_id, amount)
      select id, 'wallet'::public.account_kind, $1::uuid, $3::numeric from tx
      union all
      select id, 'adjustment_clearing'::public.account_kind, null::uuid, -$3::numeric from tx
      returning transaction_id
    `, [userId, reason, amount])).rows[0].transaction_id;
    return id;
  }

  const multiTx = await sourceTx(multi, 2500, 'td-fin-001 multi cycle source');
  const multiRes = asObj((await db.query(
    `select public.apply_reader_topup_cycle($1::uuid, $2::numeric, $3::uuid) j`,
    [multi, 2500, multiTx],
  )).rows[0].j);
  ok(multiRes.applied === true && num(multiRes.bonus_total) === 55, `2500 in one apply pays two full tubes and a mid (got ${multiRes.bonus_total})`);
  ok(num(multiRes.progress) === 500 && multiRes.mid_awarded === true && num(multiRes.cycles_completed) === 2, '2500 leaves progress 500, mid awarded, 2 cycles');
  ok(multiRes.rank_id === 'silver', `two completed cycles reach silver (got ${multiRes.rank_id})`);
  ok(Array.isArray(multiRes.awards) && multiRes.awards.length === 5, 'award list is mid, full, mid, full, mid');
  const replay = asObj((await db.query(
    `select public.apply_reader_topup_cycle($1::uuid, $2::numeric, $3::uuid) j`,
    [multi, 2500, multiTx],
  )).rows[0].j);
  ok(replay.replayed === true && replay.applied === false && num(replay.bonus_total) === 55, 'same source transaction does not pay the cycle bonus twice');
  const multiBal = num((await db.query(`select public.wallet_balance($1::uuid) b`, [multi])).rows[0].b);
  ok(multiBal === 2555, `replay leaves balance at 2500 + 55 (got ${multiBal})`);

  const stdTx = await sourceTx(standard, 600, 'td-fin-001 standard deal source');
  const stdRes = asObj((await db.query(
    `select public.apply_reader_topup_cycle($1::uuid, $2::numeric, $3::uuid) j`,
    [standard, 600, stdTx],
  )).rows[0].j);
  ok(stdRes.applied === false && stdRes.reason === 'STANDARD_DEAL' && num(stdRes.bonus_total) === 0, 'standard deal still skips tube bonuses');
  const stdCycle = (await db.query(`select progress, lifetime_topup from public.reader_topup_cycle where user_id = $1`, [standard])).rows[0];
  ok(num(stdCycle.progress) === 0 && num(stdCycle.lifetime_topup) === 600, 'standard deal records lifetime top-up without progress');
  const stdFrame = (await db.query(`select comment_frame from public.profiles where id = $1`, [standard])).rows[0].comment_frame;
  ok(stdFrame === null, 'standard deal does not rewrite comment_frame');

  const invalid = asObj((await db.query(
    `select public.apply_reader_topup_cycle($1::uuid, 0, $2::uuid) j`,
    [reader, multiTx],
  )).rows[0].j);
  ok(invalid.applied === false && invalid.reason === 'INVALID', 'amounts under 0.01 stay rejected');

  console.log(`\n${passed} TD-FIN-001 checks passed.`);
} finally {
  await db.close();
}
