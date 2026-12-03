/**
 * Apply migration 0050_work_access_controls.sql
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const file = path.resolve(__dirname, '../migrations/0050_work_access_controls.sql');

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
console.log('running 0050_work_access_controls.sql');
try {
  await client.query(fs.readFileSync(file, 'utf8'));
  console.log('ok');
  const check = await client.query(`
    select column_name
    from information_schema.columns
    where table_schema = 'public' and table_name = 'works'
      and column_name in ('require_phone_verify', 'country_access_mode', 'country_codes')
    order by column_name
  `);
  console.log('works cols', check.rows.map((r) => r.column_name).join(', '));
} catch (err) {
  console.error('FAIL', err.message);
  await client.end();
  process.exit(1);
}
await client.end();
