/**
 * Apply migration 0057_payout_no_hold_no_min.sql
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const file = path.resolve(__dirname, '../migrations/0057_payout_no_hold_no_min.sql');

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
console.log('running 0057_payout_no_hold_no_min.sql');
try {
  await client.query(fs.readFileSync(file, 'utf8'));
  const check = await client.query(`
    select hold_days, minimum_payout from platform_settings where singleton
  `);
  const avail = await client.query(`
    select a.id, public.writer_available(a.id) as available,
           coalesce(sum(cl.amount),0) as ledger
    from authors a
    left join coin_ledger cl on cl.author_id = a.id and cl.account = 'writer_payable'
    group by a.id
    having coalesce(sum(cl.amount),0) > 0
    order by available desc
    limit 3
  `);
  console.log('settings', check.rows[0]);
  console.log('sample available', avail.rows);
  console.log('ok');
} catch (err) {
  console.error('FAIL', err.message);
  await client.end();
  process.exit(1);
}
await client.end();
