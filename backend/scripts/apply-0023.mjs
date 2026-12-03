/**
 * Apply migration 0023_writer_apply_marketing_code.sql
 * Usage: DATABASE_URL=postgresql://... node backend/scripts/apply-0023.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const file = path.resolve(__dirname, '../migrations/0023_writer_apply_marketing_code.sql');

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
console.log('running 0023_writer_apply_marketing_code.sql');
try {
  await client.query(sql);
  console.log('ok');
} catch (err) {
  console.error('FAIL', err.message);
  await client.end();
  process.exit(1);
}

const check = await client.query(`
  select column_name
  from information_schema.columns
  where table_schema='public' and table_name='authors' and column_name='marketing_code'
`);
console.log(check.rows[0] ?? 'missing');
await client.end();
