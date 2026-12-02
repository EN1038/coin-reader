/**
 * Reproduce TD-FIN-001 without changing finance logic.
 */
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
loadEnv(path.join(root, '.env'));

const c = new pg.Client({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });
await c.connect();

const def = (await c.query(`
  select pg_get_functiondef(p.oid) d from pg_proc p
  join pg_namespace n on n.oid=p.pronamespace
  where n.nspname='public' and p.proname='apply_reader_topup_cycle'
`)).rows[0].d;

const updateHit = def.split('\n').findIndex((l) => /set\s+progress\s*=\s*progress/i.test(l));
console.log('ambiguous_set_line_index', updateHit);
console.log('snippet', def.split('\n').slice(Math.max(0, updateHit - 2), updateHit + 6).join('\n'));

const packCols = (await c.query(`
  select column_name from information_schema.columns
  where table_schema='public' and table_name='coin_packs' order by 1
`)).rows.map((r) => r.column_name);
console.log('coin_packs cols', packCols.join(','));
const pack = (await c.query(`select id::text from public.coin_packs limit 1`)).rows[0];
console.log('pack', pack);

const admin = (await c.query(`select user_id::text id from public.app_admins where role='superadmin' limit 1`)).rows[0];
const reader = (await c.query(`select id::text from public.profiles where status='active' order by created_at desc limit 1`)).rows[0];

await c.query('begin');
await c.query(`select set_config('request.jwt.claim.sub', $1, true)`, [admin.id]);
await c.query(`select set_config('request.jwt.claim.role', 'authenticated', true)`);
await c.query(`set local role authenticated`);
try {
  const r = await c.query(`select public.soft_mock_topup_pack($1::uuid, $2::uuid) j`, [pack.id, reader.id]);
  console.log('RESULT_OK', JSON.stringify(r.rows[0].j).slice(0, 200));
  await c.query('rollback'); // do not keep finance side effects from probe
} catch (e) {
  console.log('RESULT_ERR', e.message);
  try { await c.query('rollback'); } catch { /* */ }
}
await c.end();
