import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
function loadEnv(file) {
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const t = line.trim();
    if (!t || t.startsWith('#')) continue;
    const i = t.indexOf('=');
    if (i < 1) continue;
    const k = t.slice(0, i).trim();
    let v = t.slice(i + 1).trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
    if (!process.env[k]) process.env[k] = v;
  }
}
loadEnv(path.join(root, 'web/.env'));
loadEnv(path.join(root, 'web/.env.local'));
loadEnv(path.join(root, 'backend/.env'));

const client = new pg.Client({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });
await client.connect();

const checks = [
  // 0089–0097 collection
  { id: '0089', sql: `select to_regclass('public.reader_stats') is not null as ok` },
  { id: '0090', sql: `select to_regprocedure('public.evaluate_reader_achievements(uuid)') is not null as ok` },
  { id: '0091', sql: `select to_regclass('public.collection_outbox') is not null as ok` },
  { id: '0092', sql: `select to_regclass('public.creator_reward_defs') is not null as ok` },
  { id: '0093', sql: `select exists(select 1 from pg_proc where proname='admin_review_creator_reward') as ok` },
  { id: '0094', sql: `select to_regclass('public.collection_events') is not null or exists(select 1 from pg_proc where proname like '%collection_event%') as ok` },
  { id: '0095', sql: `select exists(select 1 from information_schema.columns where table_schema='public' and table_name='collection_items' and column_name='server_verified_at') as ok` },
  { id: '0096', sql: `select exists(select 1 from pg_proc where proname='admin_review_creator_reward') as ok` },
  { id: '0097', sql: `select exists(select 1 from pg_proc where proname like '%outbox%reclaim%' or proname like '%reclaim%outbox%') or to_regclass('public.collection_outbox') is not null as ok` },
  // 0098–0099 age/homepage
  { id: '0098', sql: `select exists(select 1 from information_schema.columns where table_schema='public' and table_name='works' and column_name='age_rating') as ok` },
  { id: '0099', sql: `select exists(select 1 from pg_proc where proname like '%age_rating%' or exists(select 1 from information_schema.columns where table_schema='public' and column_name='age_rating')) as ok` },
  // 0100 FIN-001
  { id: '0100', sql: `select pg_get_functiondef('public.apply_reader_topup_cycle(uuid,numeric,uuid)'::regprocedure) like '%v_progress%' as ok` },
  // 0101 mark payout without mock
  { id: '0101', sql: `select pg_get_functiondef('public.admin_mock_pay_payout(uuid,text)'::regprocedure) not like '%mock_enabled%' as ok` },
  // 0102 anonymous takedown
  { id: '0102', sql: `select exists(select 1 from pg_proc where proname in ('submit_copyright_takedown_notice','submit_takedown_notice_anon','public_submit_takedown')) or exists(select 1 from information_schema.columns where table_schema='public' and table_name='takedown_requests' and column_name='reporter_email') or exists(select 1 from pg_proc where proname ilike '%takedown%') as ok` },
];

const out = {};
for (const c of checks) {
  try {
    const r = await client.query(c.sql);
    out[c.id] = Boolean(r.rows[0]?.ok);
  } catch (e) {
    out[c.id] = `ERR:${e.message}`;
  }
}

// More precise 0102 probes
const takedownFns = await client.query(`
  select p.proname
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
  where n.nspname='public' and p.proname ilike '%takedown%'
  order by 1
`);
const takedownCols = await client.query(`
  select column_name from information_schema.columns
  where table_schema='public' and table_name='takedown_requests'
  order by ordinal_position
`);

// schema_migrations / supabase if any
const migTables = await client.query(`
  select to_regclass('public.schema_migrations') as schema_migrations,
         to_regclass('supabase_migrations.schema_migrations') as supabase_migrations
`);

console.log(JSON.stringify({
  checks: out,
  takedown_fns: takedownFns.rows.map((r) => r.proname),
  takedown_cols: takedownCols.rows.map((r) => r.column_name),
  mig_tables: migTables.rows[0],
}, null, 2));

await client.end();
