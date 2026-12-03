/**
 * Apply migration 0019_work_types.sql
 * Usage: DATABASE_URL=postgresql://... node backend/scripts/apply-0019.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const file = path.resolve(__dirname, '../migrations/0019_work_types.sql');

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
console.log('running 0019_work_types.sql');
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
    to_regclass('public.work_types') is not null as work_types,
    (select count(*)::int from public.work_types) as work_type_count
`);
console.log(checks.rows[0]);
await client.end();
