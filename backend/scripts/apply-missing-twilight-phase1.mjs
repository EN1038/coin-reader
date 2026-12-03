import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '../..');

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

loadEnv(path.join(root, 'backend/.env'));
const url = process.env.DATABASE_URL;
if (!url) {
  console.error('DATABASE_URL missing');
  process.exit(1);
}

const client = new pg.Client({ connectionString: url, ssl: { rejectUnauthorized: false } });
await client.connect();

async function status() {
  const cols = await client.query(`
    select column_name from information_schema.columns
    where table_schema='public' and table_name='profiles' and column_name='profile_frame'
  `);
  const tables = await client.query(`
    select tablename from pg_tables where schemaname='public'
      and tablename in ('collection_items','reader_qualified_reads')
  `);
  const funcs = await client.query(`
    select proname from pg_proc p
    join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='public' and proname in (
      'admin_set_profile_cosmetics','collection_grant_item',
      'report_qualified_read_progress','collection_bridge_legacy_frames'
    )
  `);
  const names = new Set(funcs.rows.map((r) => r.proname));
  const tabs = new Set(tables.rows.map((r) => r.tablename));
  return {
    '0082': cols.rows.length > 0 && names.has('admin_set_profile_cosmetics'),
    '0083': tabs.has('collection_items') && names.has('collection_grant_item'),
    '0084': tabs.has('reader_qualified_reads') && names.has('report_qualified_read_progress'),
    '0085': names.has('collection_bridge_legacy_frames'),
  };
}

async function applyOne(id, file) {
  const before = await status();
  if (before[id]) {
    console.log(JSON.stringify({ migration: id, action: 'skip_already_applied' }));
    return { id, action: 'skip_already_applied' };
  }
  const sqlPath = path.join(root, 'backend/migrations', file);
  const sql = fs.readFileSync(sqlPath, 'utf8');
  console.log(JSON.stringify({ migration: id, action: 'applying', file }));
  try {
    await client.query(sql);
  } catch (e) {
    console.error(JSON.stringify({ migration: id, action: 'FAIL', error: e.message }));
    throw e;
  }
  const after = await status();
  if (!after[id]) {
    throw new Error(`Migration ${id} ran but status probe still false`);
  }
  console.log(JSON.stringify({ migration: id, action: 'applied_ok' }));
  return { id, action: 'applied_ok' };
}

const plan = [
  ['0082', '0082_profile_cosmetics_admin.sql'],
  ['0083', '0083_twilight_collection_foundation.sql'],
  ['0084', '0084_twilight_collection_qualified_reads.sql'],
  ['0085', '0085_twilight_collection_legacy_bridge.sql'],
];

console.log(JSON.stringify({ phase: 'before', status: await status() }, null, 2));
const results = [];
for (const [id, file] of plan) {
  results.push(await applyOne(id, file));
}
console.log(JSON.stringify({ phase: 'after', status: await status(), results }, null, 2));
await client.end();
