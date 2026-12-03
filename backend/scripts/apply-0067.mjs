import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const file = path.resolve(__dirname, '../migrations/0067_retire_referral_and_tickets.sql');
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
  const gone = await client.query(`
    select to_regclass('public.ticket_ledger') as ticket_ledger,
           to_regclass('public.referral_codes') as referral_codes,
           to_regclass('public.referral_rewards') as referral_rewards,
           to_regprocedure('public.credit_referral_reward(uuid,numeric,uuid)') as credit_referral,
           to_regprocedure('public.my_referral_info()') as my_referral
  `);
  const ticketsCol = await client.query(`
    select column_name from information_schema.columns
    where table_schema='public' and table_name='check_ins' and column_name='tickets'
  `);
  console.log(gone.rows[0]);
  console.log('check_ins.tickets', ticketsCol.rows);
  console.log('ok');
} catch (e) {
  console.error('FAIL', e.message);
  await client.end();
  process.exit(1);
}
await client.end();
