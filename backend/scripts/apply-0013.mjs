import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const sql = fs.readFileSync(path.join(__dirname, '../migrations/0013_chapter_writer.sql'), 'utf8');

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
const cols = await client.query(
  `select column_name from information_schema.columns
   where table_schema='public' and table_name='chapters'
     and column_name in ('description','reading_format','page_count','views')
   order by column_name`,
);
console.log('chapter cols', cols.rows.map((r) => r.column_name));
const fns = await client.query(
  `select proname from pg_proc p join pg_namespace n on n.oid=p.pronamespace
   where n.nspname='public'
     and proname in ('publish_chapter','hide_chapter','writer_set_chapter_pages','writer_update_chapter','writer_set_chapter_content','log_chapter_edit')
   order by proname`,
);
console.log('rpcs', fns.rows.map((r) => r.proname));
console.log('migration 0013 ok');
await client.end();
