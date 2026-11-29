/**
 * Apply migration 0045_categories_anon_read.sql
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const file = path.resolve(__dirname, '../migrations/0045_categories_anon_read.sql');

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
console.log('running 0045_categories_anon_read.sql');
try {
  await client.query(fs.readFileSync(file, 'utf8'));
  console.log('ok');
} catch (err) {
  console.error('FAIL', err.message);
  await client.end();
  process.exit(1);
}

const pol = await client.query(`
  select pol.polname, pg_get_expr(pol.polqual, pol.polrelid) as using_expr
  from pg_policy pol
  join pg_class c on c.oid = pol.polrelid
  join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relname = 'categories' and pol.polname = 'categories_public_read'
`);
console.log({ policy: pol.rows[0] ?? null });

const grants = await client.query(`
  select grantee, privilege_type
  from information_schema.role_table_grants
  where table_schema = 'public' and table_name = 'categories' and privilege_type = 'SELECT'
  order by grantee
`);
console.log({ select_grants: grants.rows });

await client.end();
