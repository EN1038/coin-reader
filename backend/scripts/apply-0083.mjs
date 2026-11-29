import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const file = path.resolve(__dirname, '../migrations/0083_twilight_collection_foundation.sql');

if (!process.env.DATABASE_URL) {
  console.error('DATABASE_URL missing');
  process.exit(1);
}

const client = new pg.Client({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false },
});

await client.connect();
try {
  await client.query(fs.readFileSync(file, 'utf8'));
  const tables = await client.query(`
    select tablename
    from pg_tables
    where schemaname = 'public'
      and tablename in (
        'collection_settings',
        'collection_items',
        'collection_grant_events',
        'collection_grant_revocations',
        'collection_ownership',
        'collection_equipment'
      )
    order by 1
  `);
  console.log('tables', tables.rows.map((r) => r.tablename));
  console.log('ok');
} catch (e) {
  console.error('FAIL', e.message);
  await client.end();
  process.exit(1);
}
await client.end();
