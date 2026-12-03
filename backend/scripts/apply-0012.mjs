import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const sql = fs.readFileSync(path.join(__dirname, '../migrations/0012_writer_real_path.sql'), 'utf8');

if (!process.env.DATABASE_URL) {
  console.error('DATABASE_URL missing');
  process.exit(1);
}

const client = new pg.Client({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false },
});

await client.connect();
await client.query(sql);
const admins = await client.query(
  `select u.email, a.role
   from public.app_admins a
   join auth.users u on u.id = a.user_id`,
);
console.log('admins', admins.rows);
console.log('migration 0012 ok');
await client.end();
