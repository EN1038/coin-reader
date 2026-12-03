import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const file = path.resolve(__dirname, '../migrations/0077_platform_tunables_retire_checkin.sql');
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
  const settings = await client.query(`
    select minimum_payout, payout_extra_fee, hold_days, diamond_to_gold_rate
    from public.platform_settings
    where singleton
  `);
  const ranks = await client.query(`
    select id, bonus_percent from public.reader_rank_defs order by sort_order
  `);
  const fns = await client.query(`
    select p.proname
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname in (
        'claim_check_in',
        'check_in_calendar',
        'reader_achievement',
        'admin_upsert_reader_rank_def',
        'admin_get_payout_platform_settings',
        'admin_update_payout_platform_settings',
        'convert_diamond_to_gold',
        'request_payout',
        'my_writer_finance'
      )
    order by p.proname
  `);
  console.log('settings', settings.rows[0]);
  console.log('ranks', ranks.rows);
  console.log('functions', fns.rows.map((r) => r.proname));
  console.log('ok');
} catch (e) {
  console.error('FAIL', e.message);
  await client.end();
  process.exit(1);
}
await client.end();
