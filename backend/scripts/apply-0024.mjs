/**
 * Apply migration 0024_writer_commission_v2.sql
 * Usage: DATABASE_URL=postgresql://... node backend/scripts/apply-0024.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const file = path.resolve(__dirname, '../migrations/0024_writer_commission_v2.sql');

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
console.log('running 0024_writer_commission_v2.sql');
try {
  await client.query(sql);
  console.log('ok');
} catch (err) {
  console.error('FAIL', err.message);
  await client.end();
  process.exit(1);
}

const defs = await client.query(`
  select id, fee_bps, promote_target, maintain_need, payouts_per_month, can_promo_banner
  from public.writer_tier_defs order by level
`);
console.log(defs.rows);
await client.end();
