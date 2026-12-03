/**
 * Apply migration 0018_writer_apply_payout_profile.sql
 * Usage: DATABASE_URL=postgresql://... node backend/scripts/apply-0018.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const file = path.resolve(__dirname, '../migrations/0018_writer_apply_payout_profile.sql');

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
const sql = fs.readFileSync(file, 'utf8');
console.log('running 0018_writer_apply_payout_profile.sql');
try {
  await client.query(sql);
  console.log('ok');
} catch (err) {
  console.error('FAIL', err.message);
  await client.end();
  process.exit(1);
}

const checks = await client.query(`
  select
    exists(
      select 1 from information_schema.columns
      where table_schema='public' and table_name='authors' and column_name='content_types'
    ) as authors_content_types,
    to_regclass('public.author_payout_profiles') is not null as payout_profiles,
    exists(
      select 1 from pg_proc p
      join pg_namespace n on n.oid=p.pronamespace
      where n.nspname='public' and p.proname='writer_upsert_payout_profile'
    ) as upsert_rpc
`);
console.log(checks.rows[0]);
await client.end();
