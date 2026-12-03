import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const file = path.resolve(__dirname, '../migrations/0068_reader_crm_lite.sql');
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
  const cols = await client.query(`
    select column_name from information_schema.columns
    where table_schema='public' and table_name='profiles'
      and column_name in ('crm_notes','crm_tags')
    order by column_name
  `);
  const fns = await client.query(`
    select p.proname
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname='public'
      and p.proname in (
        'admin_set_profile_crm',
        'admin_notify_reader',
        'admin_crm_issue_winback_code',
        'admin_list_reader_crm_cohort',
        'admin_list_users'
      )
    order by p.proname
  `);
  console.log('profile cols', cols.rows);
  console.log('functions', fns.rows.map((r) => r.proname));
  console.log('ok');
} catch (e) {
  console.error('FAIL', e.message);
  await client.end();
  process.exit(1);
}
await client.end();
