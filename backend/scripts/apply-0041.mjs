/**
 * Apply migration 0041_reports_takedown_referral.sql
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const file = path.resolve(__dirname, '../migrations/0041_reports_takedown_referral.sql');

if (!process.env.DATABASE_URL) {
  console.error('DATABASE_URL missing');
  process.exit(1);
}

const client = new pg.Client({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false },
  connectionTimeoutMillis: 30000,
});
await client.connect();
console.log('running 0041_reports_takedown_referral.sql');
try {
  await client.query(fs.readFileSync(file, 'utf8'));
  console.log('ok');
} catch (err) {
  console.error('FAIL', err.message);
  await client.end();
  process.exit(1);
}

const fns = await client.query(`
  select p.proname
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public'
    and p.proname in (
      'credit_referral_reward','admin_list_reports','admin_review_report',
      'submit_takedown','admin_list_takedowns','admin_review_takedown',
      'admin_moderation_counts'
    )
  order by 1
`);
console.log({ rpcs: fns.rows.map((r) => r.proname) });

const grant = await client.query(`
  select pg_get_functiondef(p.oid) as def
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname = 'admin_grant_gold'
`);
console.log({
  grant_calls_referral: /credit_referral_reward/.test(String(grant.rows[0]?.def ?? '')),
  work_url_col: (await client.query(`
    select 1 from information_schema.columns
    where table_schema='public' and table_name='takedown_requests' and column_name='work_url'
  `)).rowCount > 0,
});
await client.end();
