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

const c = new pg.Client({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });
await c.connect();
const grants = await c.query(`
  select grantee, privilege_type
  from information_schema.role_table_grants
  where table_schema='public' and table_name='profiles'
    and grantee in ('anon','authenticated','public')
  order by grantee, privilege_type
`);
console.log('profiles grants', grants.rows);

const pols = await c.query(`
  select polname, polcmd, pg_get_expr(polqual, polrelid) as using_expr
  from pg_policy
  where polrelid = 'public.profiles'::regclass
`);
console.log('profiles policies', JSON.stringify(pols.rows, null, 2));

// Try as anon via set role
await c.query('begin');
await c.query('set local role anon');
await c.query('set local request.jwt.claim.role = \'anon\'');
try {
  const r = await c.query(`select id, name from public.categories where active order by sort_order limit 5`);
  console.log('as anon categories ok', r.rows);
} catch (e) {
  console.log('as anon categories FAIL', e.message);
}
try {
  const r = await c.query(`select id from public.profiles limit 1`);
  console.log('as anon profiles ok', r.rowCount);
} catch (e) {
  console.log('as anon profiles FAIL', e.message);
}
await c.query('rollback');
await c.end();
