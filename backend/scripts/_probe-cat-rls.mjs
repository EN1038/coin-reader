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
loadEnv(path.join(root, 'web/.env.local'));
loadEnv(path.join(root, 'backend/.env'));

const url = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL;
const anon = process.env.VITE_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY;
console.log('url', url ? url.slice(0, 40) : null);
console.log('anon', anon ? `${anon.slice(0, 12)}…` : null);

if (!url || !anon) {
  console.error('missing supabase url/anon');
  process.exit(1);
}

const res = await fetch(`${url}/rest/v1/categories?select=id,name,slug,active,requires_adult&active=eq.true&order=sort_order&limit=5`, {
  headers: {
    apikey: anon,
    Authorization: `Bearer ${anon}`,
  },
});
const text = await res.text();
console.log('status', res.status);
console.log(text.slice(0, 800));

const c = new pg.Client({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });
await c.connect();
const pols = await c.query(`
  select polname, polcmd, pg_get_expr(polqual, polrelid) as using_expr,
         pg_get_expr(polwithcheck, polrelid) as check_expr,
         polroles::regrole[]
  from pg_policy
  where polrelid = 'public.categories'::regclass
`);
console.log('policies', JSON.stringify(pols.rows, null, 2));
const grants = await c.query(`
  select grantee, privilege_type
  from information_schema.role_table_grants
  where table_schema='public' and table_name='categories'
  order by grantee, privilege_type
`);
console.log('grants', grants.rows);
await c.end();
