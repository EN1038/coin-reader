import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const file = path.resolve(__dirname, '../migrations/0078_admin_dashboard_economy.sql');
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
  const fn = await client.query(`
    select pg_get_functiondef(p.oid) like '%topup_margin_assumed_thb%' as has_econ
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'admin_dashboard_stats'
  `);
  const snap = await client.query(`
    select
      (select coalesce(sum(amount),0) from public.coin_ledger where account='wallet') as gold,
      (select coalesce(sum(amount),0) from public.coin_ledger where account='writer_payable') as diamond,
      (select coalesce(sum(amount),0) from public.coin_ledger where account='platform_revenue') as platform_rev,
      (select coalesce(sum(fee_amount),0) from public.payout_requests where status<>'rejected') as payout_fees,
      (select coalesce(sum(cycles_completed),0) from public.reader_topup_cycle) as cycles
  `);
  console.log('has_econ', fn.rows[0]?.has_econ);
  console.log('snap', snap.rows[0]);
  console.log('ok');
} catch (e) {
  console.error('FAIL', e.message);
  await client.end();
  process.exit(1);
}
await client.end();
