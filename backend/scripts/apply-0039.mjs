/**
 * Apply migration 0039_cover_path_lock_kind.sql
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const file = path.resolve(__dirname, '../migrations/0039_cover_path_lock_kind.sql');

if (!process.env.DATABASE_URL) {
  console.error('DATABASE_URL missing');
  process.exit(1);
}

const client = new pg.Client({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false },
  connectionTimeoutMillis: 30000,
});
await client.connect();
console.log('running 0039_cover_path_lock_kind.sql');
try {
  await client.query(fs.readFileSync(file, 'utf8'));
  console.log('ok');
} catch (err) {
  console.error('FAIL', err.message);
  await client.end();
  process.exit(1);
}

const upsert = await client.query(`
  select pg_get_functiondef(p.oid) as def
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname = 'writer_upsert_work'
`);
const def = String(upsert.rows[0]?.def ?? '');
console.log({
  locks_kind: /w\.status = 'published' then w\.kind/.test(def),
  clears_cover_url: /cover_url = case[\s\S]*v_has_cover_path then null/.test(def),
});

const pol = await client.query(`
  select policyname from pg_policies
  where schemaname = 'storage' and tablename = 'objects'
    and policyname = 'reader_read_published_covers'
`);
console.log({ cover_policy: pol.rows[0]?.policyname ?? null });
await client.end();
