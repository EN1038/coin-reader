import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const envPath = path.resolve(__dirname, '../.env');

function loadEnvFile(file) {
  if (!fs.existsSync(file)) return;
  const text = fs.readFileSync(file, 'utf8');
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq < 1) continue;
    const key = trimmed.slice(0, eq).trim();
    let value = trimmed.slice(eq + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    if (!process.env[key]) process.env[key] = value;
  }
}

loadEnvFile(envPath);
const url = process.env.DATABASE_URL || '';
if (!url) {
  console.log(JSON.stringify({ class: 'missing', reason: 'DATABASE_URL not set', applied: false }, null, 2));
  process.exit(0);
}

let parsed;
try {
  parsed = new URL(url);
} catch {
  console.log(JSON.stringify({ class: 'unknown', reason: 'DATABASE_URL unparseable', applied: false }, null, 2));
  process.exit(0);
}

const host = parsed.hostname.toLowerCase();
const dbName = parsed.pathname.replace(/^\//, '').toLowerCase();
const user = parsed.username.toLowerCase();
const blob = `${host} ${dbName} ${user}`;
function hasWord(re) { return re.test(blob); }

let envClass = 'unknown';
if (host === 'localhost' || host === '127.0.0.1' || host.endsWith('.local')) envClass = 'local';
else if (hasWord(/\b(prod|production|prd)\b/)) envClass = 'production';
else if (hasWord(/\b(staging|stage|stg)\b/)) envClass = 'staging';
else if (hasWord(/\b(dev|development|test|testing|sandbox|preview)\b/)) envClass = 'development';
// Do not treat the substring "stg" inside "postgres" as staging.

const client = new pg.Client({
  connectionString: url,
  ssl: { rejectUnauthorized: false },
});

const facts = {
  class: envClass,
  applied: false,
  host_kind: host.includes('supabase') ? 'supabase' : (host === 'localhost' || host === '127.0.0.1' ? 'loopback' : 'remote'),
  db_name_len: dbName.length,
  user_present: Boolean(parsed.username),
};

try {
  await client.connect();
  const cols = await client.query(`
    select column_name
    from information_schema.columns
    where table_schema = 'public' and table_name = 'profiles'
      and column_name in ('profile_frame', 'comment_frame')
  `);
  const tables = await client.query(`
    select tablename from pg_tables
    where schemaname = 'public'
      and tablename in ('collection_items', 'reader_qualified_reads', 'writer_blocks')
  `);
  const funcs = await client.query(`
    select p.proname
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname in ('admin_upsert_legal_page', 'writer_block_user', 'admin_set_profile_cosmetics', 'collection_grant_item')
  `);
  const mig = await client.query(`
    select to_regclass('supabase_migrations.schema_migrations') is not null as has_schema_migrations
  `);
  facts.profile_frame = cols.rows.some((r) => r.column_name === 'profile_frame');
  facts.comment_frame = cols.rows.some((r) => r.column_name === 'comment_frame');
  facts.tables = tables.rows.map((r) => r.tablename).sort();
  facts.functions = funcs.rows.map((r) => r.proname).sort();
  facts.has_schema_migrations = Boolean(mig.rows[0]?.has_schema_migrations);
  facts.reachable = true;
} catch (e) {
  facts.reachable = false;
  facts.error = e instanceof Error ? e.message.slice(0, 180) : 'query failed';
} finally {
  try { await client.end(); } catch { /* ignore */ }
}

console.log(JSON.stringify(facts, null, 2));
if (envClass === 'production' || envClass === 'unknown' || envClass === 'staging') {
  console.log('BLOCKER: do not apply migrations');
}
