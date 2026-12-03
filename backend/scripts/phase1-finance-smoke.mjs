import pg from 'pg';

const client = new pg.Client({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });
await client.connect();
await client.query('reset role');
const results = [];
function rec(name, status, detail = '') {
  results.push({ name, status, detail });
  console.log(`${status} ${name}${detail ? ` — ${detail}` : ''}`);
}

const fns = await client.query(`
  select proname from pg_proc p
  join pg_namespace n on n.oid=p.pronamespace
  where n.nspname='public' and proname in (
    'unlock_chapter','mock_topup','wallet_balance','request_payout',
    'admin_adjust_wallet','record_chapter_view'
  )
  order by 1
`);
const names = new Set(fns.rows.map((r) => r.proname));
for (const n of ['unlock_chapter','mock_topup','wallet_balance','request_payout','record_chapter_view']) {
  rec(`function ${n} exists`, names.has(n) ? 'PASS' : 'FAIL');
}

const ledgerBalanced = await client.query(`
  select count(*)::int n
  from (
    select transaction_id
    from public.coin_ledger
    group by transaction_id
    having sum(amount) <> 0
  ) x
`);
rec('coin_ledger transactions balanced', ledgerBalanced.rows[0].n === 0 ? 'PASS' : 'FAIL', `unbalanced=${ledgerBalanced.rows[0].n}`);

const ranking = await client.query(`
  select to_regclass('public.work_rank_snapshots') is not null
      or exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and proname ilike '%rank%') as ok
`);
rec('ranking artifacts still present', ranking.rows[0].ok ? 'PASS' : 'FAIL');

const cycle = await client.query(`select to_regclass('public.reader_topup_cycle') is not null as ok`);
rec('reader_topup_cycle present', cycle.rows[0].ok ? 'PASS' : 'FAIL');

const tiers = await client.query(`
  select exists(
    select 1 from information_schema.tables
    where table_schema='public' and table_name in ('writer_tiers','author_tiers','author_tier_history','writer_tier_defs')
  ) or exists(
    select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='public' and (proname ilike '%writer_tier%' or proname ilike '%author_tier%')
  ) as ok
`);
rec('writer tier artifacts present', tiers.rows[0].ok ? 'PASS' : 'FAIL');

const admin = (await client.query(`select user_id from public.app_admins where role='superadmin' limit 1`)).rows[0]?.user_id;
if (admin) {
  const bal = await client.query(`select public.wallet_balance($1) b`, [admin]);
  rec('wallet_balance callable', bal.rows[0].b != null ? 'PASS' : 'FAIL', `balance=${bal.rows[0].b}`);
}

console.log(JSON.stringify({ summary: results.reduce((a, r) => { a[r.status]=(a[r.status]|0)+1; return a; }, {}), results }, null, 2));
await client.end();
if (results.some((r) => r.status === 'FAIL')) process.exit(1);
