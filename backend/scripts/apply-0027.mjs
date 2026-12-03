/**
 * Apply 0027 pending_review status + RPCs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const files = [
  '0027_pending_review_status.sql',
  '0027b_pending_review_rpcs.sql',
];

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

for (const name of files) {
  const file = path.resolve(__dirname, '../migrations', name);
  console.log('running', name);
  try {
    await client.query(fs.readFileSync(file, 'utf8'));
    console.log('ok', name);
  } catch (err) {
    console.error('FAIL', name, err.message);
    await client.end();
    process.exit(1);
  }
}

const enums = await client.query(`
  select e.enumlabel
  from pg_type t
  join pg_enum e on e.enumtypid = t.oid
  where t.typname = 'content_status'
  order by e.enumsortorder
`);
console.log('content_status', enums.rows.map((r) => r.enumlabel));

const fns = await client.query(`
  select proname from pg_proc
  where proname in ('submit_chapter_for_review','admin_approve_chapter','admin_reject_chapter')
  order by proname
`);
console.log('fns', fns.rows.map((r) => r.proname));
await client.end();
