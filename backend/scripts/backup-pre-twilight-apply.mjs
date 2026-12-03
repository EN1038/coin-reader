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

const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const outDir = path.join(root, 'backend', 'backups', `pre-twilight-apply-${stamp}`);
fs.mkdirSync(outDir, { recursive: true });

const client = new pg.Client({ connectionString: url, ssl: { rejectUnauthorized: false } });
await client.connect();

const schemaDump = await client.query(`
  select n.nspname as schema, c.relname as name, c.relkind,
         pg_get_viewdef(c.oid, true) as viewdef
  from pg_class c
  join pg_namespace n on n.oid = c.relnamespace
  where n.nspname in ('public','storage','auth')
    and c.relkind in ('r','v','m','p')
  order by 1,2
`);
fs.writeFileSync(path.join(outDir, 'relations.json'), JSON.stringify(schemaDump.rows, null, 2));

const cols = await client.query(`
  select table_schema, table_name, column_name, data_type, is_nullable, column_default
  from information_schema.columns
  where table_schema in ('public','storage')
  order by 1,2,ordinal_position
`);
fs.writeFileSync(path.join(outDir, 'columns.json'), JSON.stringify(cols.rows, null, 2));

const funcs = await client.query(`
  select n.nspname as schema, p.proname as name, pg_get_function_identity_arguments(p.oid) as args
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public'
  order by 1,2,3
`);
fs.writeFileSync(path.join(outDir, 'functions.json'), JSON.stringify(funcs.rows, null, 2));

const policies = await client.query(`
  select schemaname, tablename, policyname, permissive, roles, cmd, qual, with_check
  from pg_policies
  where schemaname in ('public','storage')
  order by 1,2,3
`);
fs.writeFileSync(path.join(outDir, 'policies.json'), JSON.stringify(policies.rows, null, 2));

const profiles = await client.query(`
  select id, display_name, comment_frame,
         case when exists (
           select 1 from information_schema.columns
           where table_schema='public' and table_name='profiles' and column_name='profile_frame'
         ) then true else false end as has_profile_frame_column
  from public.profiles
  order by created_at nulls last
  limit 500
`);
fs.writeFileSync(path.join(outDir, 'profiles-frames-sample.json'), JSON.stringify(profiles.rows, null, 2));

const counts = await client.query(`
  select 'profiles' as name, count(*)::int as n from public.profiles
  union all select 'works', count(*)::int from public.works
  union all select 'chapters', count(*)::int from public.chapters
  union all select 'coin_ledger', count(*)::int from public.coin_ledger
  union all select 'reading_progress', count(*)::int from public.reading_progress
`);
fs.writeFileSync(path.join(outDir, 'row-counts.json'), JSON.stringify(Object.fromEntries(counts.rows.map((r) => [r.name, r.n])), null, 2));

const meta = {
  created_at: new Date().toISOString(),
  owner_confirmed_test_env: true,
  note: 'Pre-apply backup of schema metadata and sample cosmetic frame fields. No secrets included.',
  out_dir: outDir,
};
fs.writeFileSync(path.join(outDir, 'meta.json'), JSON.stringify(meta, null, 2));

console.log(JSON.stringify({ ok: true, out_dir: outDir, counts: Object.fromEntries(counts.rows.map((r) => [r.name, r.n])) }, null, 2));
await client.end();
