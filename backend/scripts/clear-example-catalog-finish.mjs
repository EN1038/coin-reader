import pg from 'pg';

const client = new pg.Client({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false },
});
await client.connect();

const works = await client.query(`select id from public.works where is_example_data = true`);
const workIds = works.rows.map((r) => r.id);
console.log('remaining example works', workIds.length);
if (!workIds.length) {
  await client.end();
  process.exit(0);
}

const chapterIds = (
  await client.query(`select id from public.chapters where work_id = any($1::uuid[])`, [workIds])
).rows.map((r) => r.id);
console.log('chapters', chapterIds.length);

// Discover comment columns
const cols = await client.query(
  `select column_name from information_schema.columns
   where table_schema='public' and table_name='comments'`,
);
console.log('comments cols', cols.rows.map((r) => r.column_name));

if (chapterIds.length) {
  try {
    const r1 = await client.query(
      `delete from public.comment_likes where comment_id in (
         select id from public.comments where chapter_id = any($1::uuid[])
       )`,
      [chapterIds],
    );
    console.log('comment_likes', r1.rowCount);
  } catch (e) {
    console.log('comment_likes skip', e.message);
  }
  try {
    const r2 = await client.query(
      `delete from public.comments where chapter_id = any($1::uuid[])`,
      [chapterIds],
    );
    console.log('comments', r2.rowCount);
  } catch (e) {
    console.log('comments skip', e.message);
  }
}

const rCh = await client.query(`delete from public.chapters where work_id = any($1::uuid[])`, [workIds]);
console.log('chapters deleted', rCh.rowCount);
const rW = await client.query(`delete from public.works where id = any($1::uuid[])`, [workIds]);
console.log('works deleted', rW.rowCount);

const left = await client.query(
  `select
     (select count(*)::int from public.works where is_example_data) as example_works,
     (select count(*)::int from public.works where not coalesce(is_example_data,false)) as real_works,
     (select count(*)::int from public.chapters) as chapters`,
);
console.log('remaining', left.rows[0]);
await client.end();
