import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const file = path.resolve(__dirname, '../migrations/0074_payout_min_200_extra_fee.sql');
if (!process.env.DATABASE_URL) {
  console.error('DATABASE_URL missing');
  process.exit(1);
}
const client = new pg.Client({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false },
});
await client.connect();
try {
  await client.query(fs.readFileSync(file, 'utf8'));
  const tiers = await client.query(`
    select id, payout_min, payout_max, payouts_per_month
    from public.writer_tier_defs
    order by level
  `);
  const plat = await client.query(`select minimum_payout from public.platform_settings where singleton`);
  const col = await client.query(`
    select column_name from information_schema.columns
    where table_schema='public' and table_name='payout_requests' and column_name='fee_amount'
  `);
  console.log('tiers', tiers.rows);
  console.log('platform_min', plat.rows[0]);
  console.log('fee_amount col', col.rows.length > 0);
  console.log('ok');
} catch (e) {
  console.error('FAIL', e.message);
  await client.end();
  process.exit(1);
}
await client.end();
