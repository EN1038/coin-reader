import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const file = path.resolve(__dirname, '../migrations/0086_twilight_collection_table_grants.sql');
if (!process.env.DATABASE_URL) {
  console.error('DATABASE_URL missing');
  process.exit(1);
}
const client = new pg.Client({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });
await client.connect();
try {
  await client.query(fs.readFileSync(file, 'utf8'));
  const grants = await client.query(`
    select grantee, table_name, privilege_type
    from information_schema.role_table_grants
    where table_schema='public'
      and table_name in ('collection_ownership','collection_items','reader_qualified_reads')
      and grantee in ('authenticated','anon')
    order by 2,1,3
  `);
  console.log(grants.rows);
  console.log('ok');
} catch (e) {
  console.error('FAIL', e.message);
  await client.end();
  process.exit(1);
}
await client.end();
