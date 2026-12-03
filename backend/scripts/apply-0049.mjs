/**
 * Apply migration 0049_writer_creator_ops.sql
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const file = path.resolve(__dirname, '../migrations/0049_writer_creator_ops.sql');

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
console.log('running 0049_writer_creator_ops.sql');
try {
  await client.query(fs.readFileSync(file, 'utf8'));
  console.log('ok');
  const check = await client.query(`
    select proname
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and proname in (
        'writer_sales_history',
        'writer_sales_daily',
        'writer_list_reports',
        'writer_list_comments',
        'writer_set_comment_status'
      )
    order by proname
  `);
  console.log('rpcs', check.rows.map((r) => r.proname).join(', '));
} catch (err) {
  console.error('FAIL', err.message);
  await client.end();
  process.exit(1);
}
await client.end();
