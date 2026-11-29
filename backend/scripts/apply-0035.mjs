/**
 * Apply migration 0035_payout_profile_drop_legacy_kyc_checks.sql
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const file = path.resolve(__dirname, '../migrations/0035_payout_profile_drop_legacy_kyc_checks.sql');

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
console.log('running 0035_payout_profile_drop_legacy_kyc_checks.sql');
try {
  await client.query(fs.readFileSync(file, 'utf8'));
  console.log('ok');
} catch (err) {
  console.error('FAIL', err.message);
  await client.end();
  process.exit(1);
}
const r = await client.query(`
  select conname from pg_constraint
  where conrelid = 'public.author_payout_profiles'::regclass
  order by conname
`);
console.log(r.rows.map((x) => x.conname));
await client.end();
