import pg from 'pg';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
function loadEnv(file) {
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const t = line.trim();
    if (!t || t.startsWith('#')) continue;
    const i = t.indexOf('=');
    if (i < 1) continue;
    const k = t.slice(0, i).trim();
    let v = t.slice(i + 1).trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
    if (!process.env[k]) process.env[k] = v;
  }
}
loadEnv(path.join(root, 'web/.env'));
loadEnv(path.join(root, 'backend/.env'));

const c = new pg.Client({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });
await c.connect();
const r = await c.query(`
  select p.proname, pg_get_function_identity_arguments(p.oid) args
  from pg_proc p
  join pg_namespace n on n.oid=p.pronamespace
  where n.nspname='public'
    and (p.proname like '%event%rule%' or p.proname like 'collection_build%' or p.proname like 'admin_upsert_event%')
  order by 1,2
`);
console.log(r.rows.map((x) => `${x.proname}(${x.args})`).join('\n'));
const chk = await c.query(`
  select pg_get_constraintdef(oid) d
  from pg_constraint
  where conrelid = 'public.collection_event_rules'::regclass and contype='c'
`);
console.log('rules checks', chk.rows);
await c.end();
