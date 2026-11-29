/**
 * Apply migration 0021_extra_categories.sql
 * Usage: DATABASE_URL=postgresql://... node backend/scripts/apply-0021.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const file = path.resolve(__dirname, '../migrations/0021_extra_categories.sql');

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
console.log('running 0021_extra_categories.sql');
try {
  await client.query(sql);
  console.log('ok');
} catch (err) {
  console.error('FAIL', err.message);
  await client.end();
  process.exit(1);
}

const checks = await client.query(`
  select name, slug, requires_adult, sort_order
  from public.categories
  where slug in ('mature', 'harem', 'adventure')
  order by sort_order
`);
console.log(checks.rows);
await client.end();
