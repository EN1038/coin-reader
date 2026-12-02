import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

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

const def = await c.query(`
  select pg_get_functiondef(p.oid) d
  from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where n.nspname='public' and p.proname='apply_reader_topup_cycle'
`);
const src = def.rows[0]?.d || '';
const lines = src.split('\n');
const hits = [];
lines.forEach((l, i) => {
  if (/\bprogress\b/i.test(l)) hits.push({ line: i + 1, text: l.trim().slice(0, 160) });
});
console.log('apply_reader_topup_cycle progress refs:', hits.length);
console.log(hits.slice(0, 40));

const cols = await c.query(`
  select table_name, column_name
  from information_schema.columns
  where table_schema='public' and column_name='progress'
  order by 1
`);
console.log('tables with progress col:', cols.rows);

// Reproduce ambiguity if possible (dry) — find pack
const pack = (await c.query(`select id::text from public.coin_packs where active is true or true order by created_at limit 1`)).rows[0];
console.log('pack', pack);

await c.end();
