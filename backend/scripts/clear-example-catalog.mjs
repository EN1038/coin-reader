/**
 * Delete mock/seeded catalog works from live Supabase.
 * Keeps auth users, app_admins, real writer drafts (is_example_data=false).
 * Usage: DATABASE_URL=... node backend/scripts/clear-example-catalog.mjs
 */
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

const works = await client.query(
  `select id, slug, title from public.works where is_example_data = true`,
);
const workIds = works.rows.map((r) => r.id);
console.log('example works to clear:', workIds.length);

if (workIds.length) {
  // Dependent reader rows (ignore missing tables)
  const stmts = [
    `delete from public.comment_likes where comment_id in (
       select id from public.comments where chapter_id in (
         select id from public.chapters where work_id = any($1::uuid[])
       ) or work_id = any($1::uuid[])
     )`,
    `delete from public.comments where chapter_id in (
       select id from public.chapters where work_id = any($1::uuid[])
     ) or work_id = any($1::uuid[])`,
    `delete from public.chapter_contents where chapter_id in (
       select id from public.chapters where work_id = any($1::uuid[])
     )`,
    `delete from public.chapter_pages where chapter_id in (
       select id from public.chapters where work_id = any($1::uuid[])
     )`,
    `delete from public.unlocks where chapter_id in (
       select id from public.chapters where work_id = any($1::uuid[])
     ) or work_id = any($1::uuid[])`,
    `delete from public.work_purchases where work_id = any($1::uuid[])`,
    `delete from public.bookshelf where work_id = any($1::uuid[])`,
    `delete from public.reading_progress where work_id = any($1::uuid[])`,
    `delete from public.work_ratings where work_id = any($1::uuid[])`,
    `delete from public.reports where work_id = any($1::uuid[])`,
    `delete from public.takedown_requests where work_id = any($1::uuid[])`,
    `delete from public.chapters where work_id = any($1::uuid[])`,
    `delete from public.works where id = any($1::uuid[])`,
  ];

  for (const sql of stmts) {
    try {
      const r = await client.query(sql, [workIds]);
      console.log('ok', sql.slice(0, 48).replace(/\s+/g, ' '), '→', r.rowCount);
    } catch (e) {
      console.log('skip', e.message.split('\n')[0]);
    }
  }
}

const left = await client.query(
  `select
     (select count(*)::int from public.works where is_example_data) as example_works,
     (select count(*)::int from public.works where not is_example_data) as real_works,
     (select count(*)::int from public.chapters) as chapters`,
);
console.log('remaining', left.rows[0]);
await client.end();
