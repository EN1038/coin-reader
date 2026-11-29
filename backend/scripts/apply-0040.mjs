/**
 * Apply migration 0040_reader_engagement.sql
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const file = path.resolve(__dirname, '../migrations/0040_reader_engagement.sql');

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
console.log('running 0040_reader_engagement.sql');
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
      'check_in_calendar','claim_check_in','my_referral_info','tip_writer',
      'rate_work','author_follow_toggle','author_public_card','close_my_account'
    )
  order by 1
`);
console.log({ rpcs: fns.rows.map((r) => r.proname) });

const adult = await client.query(`
  select pg_get_functiondef(p.oid) as def
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname = 'work_visible'
`);
const def = String(adult.rows[0]?.def ?? '');
console.log({
  adult_gate: /is_adult/.test(def) && /'18\+'/.test(def),
  author_follows: (await client.query(`select to_regclass('public.author_follows') as t`)).rows[0]?.t,
});
await client.end();
