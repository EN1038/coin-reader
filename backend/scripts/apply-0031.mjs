/**
 * Apply migration 0031_works_author_rls_fix.sql
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const file = path.resolve(__dirname, '../migrations/0031_works_author_rls_fix.sql');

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
console.log('running 0031_works_author_rls_fix.sql');
try {
  await client.query(fs.readFileSync(file, 'utf8'));
  console.log('ok');
} catch (err) {
  console.error('FAIL', err.message);
  await client.end();
  process.exit(1);
}
const r = await client.query(`
  select pol.polname, pol.polcmd
  from pg_policy pol
  join pg_class cls on cls.oid = pol.polrelid
  join pg_namespace n on n.oid = cls.relnamespace
  where n.nspname='public' and cls.relname='works'
  order by pol.polname
`);
console.log(r.rows);
await client.end();
