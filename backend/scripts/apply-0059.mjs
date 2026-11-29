/**
 * Apply migration 0059_gold_promo_user_limits.sql
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const file = path.resolve(__dirname, '../migrations/0059_gold_promo_user_limits.sql');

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
console.log('running 0059_gold_promo_user_limits.sql');
try {
  await client.query(fs.readFileSync(file, 'utf8'));
  const cols = await client.query(`
    select column_name, data_type
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'gold_promo_codes'
      and column_name in ('max_users', 'allowed_emails')
    order by column_name
  `);
  console.log('columns', cols.rows);
  console.log('ok');
} catch (err) {
  console.error('FAIL', err.message);
  await client.end();
  process.exit(1);
}
await client.end();
