/**
 * Apply migration 0058_coin_decimals.sql
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const file = path.resolve(__dirname, '../migrations/0058_coin_decimals.sql');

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
console.log('running 0058_coin_decimals.sql');
try {
  await client.query(fs.readFileSync(file, 'utf8'));
  const cols = await client.query(`
    select column_name, data_type, numeric_scale
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'chapters'
      and column_name = 'coin_price'
  `);
  const fn = await client.query(`
    select pg_get_function_identity_arguments(p.oid) as args
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'unlock_chapter'
  `);
  console.log('chapters.coin_price', cols.rows[0]);
  console.log('unlock_chapter', fn.rows.map((r) => r.args));
  console.log('ok');
} catch (err) {
  console.error('FAIL', err.message);
  await client.end();
  process.exit(1);
}
await client.end();
