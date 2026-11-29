import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const file = path.resolve(__dirname, '../migrations/0071_reader_rank_defs.sql');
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
  const ranks = await client.query(`
    select id, label, min_lifetime, min_cycles, frame
    from public.reader_rank_defs
    order by sort_order
  `);
  const fn = await client.query(`
    select proname
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and proname in ('admin_list_reader_rank_defs', 'admin_upsert_reader_rank_def')
    order by proname
  `);
  console.log('reader_rank_defs', ranks.rows);
  console.log('functions', fn.rows.map((r) => r.proname));
  console.log('ok');
} catch (e) {
  console.error('FAIL', e.message);
  await client.end();
  process.exit(1);
}
await client.end();
