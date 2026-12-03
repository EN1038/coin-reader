/**
 * Apply migration 0043_notify_reader_tier_category_counts.sql
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const file = path.resolve(__dirname, '../migrations/0043_notify_reader_tier_category_counts.sql');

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
console.log('running 0043_notify_reader_tier_category_counts.sql');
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
      'admin_notify_writer_issue','list_my_notifications','mark_my_notifications_read',
      'reader_achievement','admin_category_work_counts'
    )
  order by 1
`);
console.log({ rpcs: fns.rows.map((r) => r.proname) });
await client.end();
