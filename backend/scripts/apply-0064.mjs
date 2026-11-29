import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const file = path.resolve(__dirname, '../migrations/0064_reader_topup_cycle.sql');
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
  const r = await client.query(`
    select proname, pg_get_function_identity_arguments(oid) args
    from pg_proc
    where pronamespace = 'public'::regnamespace
      and proname in (
        'apply_reader_topup_cycle',
        'reader_topup_cycle_status',
        'admin_topup_cycle_report',
        'admin_set_topup_deal'
      )
    order by proname
  `);
  console.log(r.rows);
  console.log('ok');
} catch (e) {
  console.error('FAIL', e.message);
  await client.end();
  process.exit(1);
}
await client.end();
