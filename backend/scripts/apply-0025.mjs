/**
 * Apply migration 0025_payout_methods_light.sql
 * Usage: DATABASE_URL=postgresql://... node backend/scripts/apply-0025.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const file = path.resolve(__dirname, '../migrations/0025_payout_methods_light.sql');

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
console.log('running 0025_payout_methods_light.sql');
try {
  await client.query(sql);
  console.log('ok');
} catch (err) {
  console.error('FAIL', err.message);
  await client.end();
  process.exit(1);
}

const cols = await client.query(`
  select column_name from information_schema.columns
  where table_schema='public' and table_name='author_payout_profiles'
    and column_name in ('method','currency','crypto_network','crypto_address','terms_accepted_at')
  order by column_name
`);
console.log(cols.rows.map((r) => r.column_name));
await client.end();
