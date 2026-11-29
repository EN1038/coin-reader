import pg from 'pg';

if (!process.env.DATABASE_URL) {
  console.error('DATABASE_URL missing');
  process.exit(1);
}

const client = new pg.Client({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false },
});
await client.connect();
const ch = await client.query(
  `select id from public.chapters where title like 'Smoke ep%'`,
);
for (const row of ch.rows) {
  await client.query(`delete from public.chapter_edit_log where chapter_id = $1`, [row.id]);
  await client.query(`delete from public.chapter_pages where chapter_id = $1`, [row.id]);
  await client.query(`delete from public.chapters where id = $1`, [row.id]);
}
const w = await client.query(
  `delete from public.works where slug like 'smoke-ch-%' returning slug`,
);
console.log('cleaned chapters', ch.rowCount, 'works', w.rowCount, w.rows);
await client.end();
