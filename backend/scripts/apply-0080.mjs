import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const file = path.resolve(__dirname, '../migrations/0080_legal_pages_cms.sql');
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
  const fns = await client.query(`
    select p.proname
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname in ('get_legal_page', 'admin_list_legal_pages', 'admin_upsert_legal_page')
    order by 1
  `);
  const snap = await client.query(`
    select id, title, version, length(body_html) as body_len, updated_at
    from public.legal_pages
    order by case id when 'tos' then 1 when 'privacy' then 2 else 3 end
  `);
  console.log('functions', fns.rows.map((r) => r.proname));
  console.log('pages', snap.rows);
  console.log('ok');
} catch (e) {
  console.error('FAIL', e.message);
  await client.end();
  process.exit(1);
}
await client.end();
