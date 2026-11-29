import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const file = path.resolve(__dirname, '../migrations/0075_writer_tier_defs_crud.sql');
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
  const checks = await client.query(`
    select conname, pg_get_constraintdef(oid) as def
    from pg_constraint
    where conrelid = 'public.writer_tier_defs'::regclass
      and conname in ('writer_tier_defs_id_check', 'writer_tier_defs_level_check')
    order by conname
  `);
  const fns = await client.query(`
    select p.proname
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname in (
        'admin_create_writer_tier_def',
        'admin_delete_writer_tier_def',
        'admin_upsert_writer_tier_def'
      )
    order by p.proname
  `);
  console.log('constraints', checks.rows);
  console.log('functions', fns.rows.map((r) => r.proname));
  console.log('ok');
} catch (e) {
  console.error('FAIL', e.message);
  await client.end();
  process.exit(1);
}
await client.end();
