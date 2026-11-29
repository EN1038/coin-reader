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
loadEnv(path.join(root, 'web/.env'));

const url = process.env.DATABASE_URL || '';
if (!url) {
  console.error('DATABASE_URL missing');
  process.exit(1);
}

const u = new URL(url);
const host = u.hostname.toLowerCase();
const refFromDb = (host.match(/^db\.([^.]+)\.supabase\.co$/) || host.match(/^([^.]+)\.supabase\.co$/))?.[1] || null;
let webRef = null;
try {
  webRef = new URL(process.env.VITE_SUPABASE_URL || '').hostname.split('.')[0] || null;
} catch {
  webRef = null;
}

const client = new pg.Client({ connectionString: url, ssl: { rejectUnauthorized: false } });
await client.connect();

const facts = {
  owner_confirmed_test_env: true,
  host_kind: host.includes('supabase') ? 'supabase' : 'other',
  project_ref_from_database_url: refFromDb,
  project_ref_from_vite_supabase_url: webRef,
  refs_match: Boolean(refFromDb && webRef && refFromDb === webRef),
};

const cols = await client.query(`
  select column_name from information_schema.columns
  where table_schema='public' and table_name='profiles'
    and column_name in ('profile_frame','comment_frame')
`);
facts.profile_frame = cols.rows.some((r) => r.column_name === 'profile_frame');
facts.comment_frame = cols.rows.some((r) => r.column_name === 'comment_frame');

const tables = await client.query(`
  select tablename from pg_tables
  where schemaname='public'
    and tablename in (
      'legal_pages','writer_blocks','collection_settings','collection_items',
      'collection_grant_events','collection_ownership','collection_equipment',
      'reader_qualified_reads','reader_qualified_read_sessions','reader_qualified_read_periods'
    )
  order by 1
`);
facts.tables = tables.rows.map((r) => r.tablename);

const funcs = await client.query(`
  select p.proname
  from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where n.nspname='public' and p.proname in (
    'admin_upsert_legal_page','writer_block_user','admin_set_profile_cosmetics',
    'collection_grant_item','report_qualified_read_progress','collection_bridge_legacy_frames',
    'collection_client_flags','mock_topup','unlock_chapter','wallet_balance'
  )
  order by 1
`);
facts.functions = funcs.rows.map((r) => r.proname);

const bucket = await client.query(`select id, public from storage.buckets where id='collection-assets'`);
facts.collection_assets_bucket = bucket.rows[0] || null;

const mig = await client.query(`select to_regclass('supabase_migrations.schema_migrations') is not null as has_mig`);
facts.has_schema_migrations = Boolean(mig.rows[0]?.has_mig);

facts.inferred = {
  '0080': facts.functions.includes('admin_upsert_legal_page'),
  '0081': facts.tables.includes('writer_blocks'),
  '0082': facts.profile_frame && facts.functions.includes('admin_set_profile_cosmetics'),
  '0083': facts.tables.includes('collection_items') && facts.functions.includes('collection_grant_item'),
  '0084': facts.tables.includes('reader_qualified_reads') && facts.functions.includes('report_qualified_read_progress'),
  '0085': facts.functions.includes('collection_bridge_legacy_frames'),
};

console.log(JSON.stringify(facts, null, 2));
await client.end();

if (!facts.refs_match) {
  console.error('BLOCKER: DATABASE_URL project ref does not match VITE_SUPABASE_URL');
  process.exit(2);
}
