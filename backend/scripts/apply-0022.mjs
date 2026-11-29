/**
 * Apply migration 0022_authors_apply_grants.sql
 * Usage: DATABASE_URL=postgresql://... node backend/scripts/apply-0022.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const file = path.resolve(__dirname, '../migrations/0022_authors_apply_grants.sql');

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
const sql = fs.readFileSync(file, 'utf8');
console.log('running 0022_authors_apply_grants.sql');
try {
  await client.query(sql);
  console.log('ok');
} catch (err) {
  console.error('FAIL', err.message);
  await client.end();
  process.exit(1);
}

const col = await client.query(`
  select privilege_type, column_name
  from information_schema.column_privileges
  where table_schema='public' and table_name='authors'
    and grantee='authenticated' and privilege_type='INSERT'
  order by column_name
`);
console.log('INSERT cols', col.rows.map((r) => r.column_name));
await client.end();
