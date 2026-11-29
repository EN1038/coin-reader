/**
 * Apply migration 0036_canvas_work_origin.sql
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const file = path.resolve(__dirname, '../migrations/0036_canvas_work_origin.sql');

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
console.log('running 0036_canvas_work_origin.sql');
try {
  await client.query(fs.readFileSync(file, 'utf8'));
  console.log('ok');
} catch (err) {
  console.error('FAIL', err.message);
  await client.end();
  process.exit(1);
}
const cols = await client.query(`
  select column_name from information_schema.columns
  where table_schema='public' and table_name='works'
    and column_name in ('origin','rights_attested_at','canvas_approved_at')
  order by column_name
`);
console.log(cols.rows);
const fns = await client.query(`
  select proname from pg_proc
  where proname in ('admin_approve_work','admin_reject_work','publish_chapter','submit_chapter_for_review')
  order by proname
`);
console.log(fns.rows);
await client.end();
