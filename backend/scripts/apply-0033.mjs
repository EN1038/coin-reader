/**
 * Apply migration 0033_reader_manga_signed_url.sql
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const file = path.resolve(__dirname, '../migrations/0033_reader_manga_signed_url.sql');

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
console.log('running 0033_reader_manga_signed_url.sql');
try {
  await client.query(fs.readFileSync(file, 'utf8'));
  console.log('ok');
} catch (err) {
  console.error('FAIL', err.message);
  await client.end();
  process.exit(1);
}
const r = await client.query(`
  select policyname from pg_policies
  where schemaname = 'storage' and tablename = 'objects'
    and policyname = 'reader_select_readable_manga_pages'
`);
console.log(r.rows);
await client.end();
