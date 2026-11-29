/**
 * Apply migration 0020_reader_adult_categories.sql
 * Usage: DATABASE_URL=postgresql://... node backend/scripts/apply-0020.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const file = path.resolve(__dirname, '../migrations/0020_reader_adult_categories.sql');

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
console.log('running 0020_reader_adult_categories.sql');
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
      where table_schema='public' and table_name='profiles' and column_name='is_adult'
    ) as profiles_is_adult,
    exists(
      select 1 from information_schema.columns
      where table_schema='public' and table_name='categories' and column_name='requires_adult'
    ) as categories_requires_adult,
    (select count(*)::int from public.categories where requires_adult) as adult_cats
`);
console.log(checks.rows[0]);
await client.end();
