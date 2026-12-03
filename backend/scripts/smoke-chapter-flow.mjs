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

const author = await client.query(
  `select a.id as author_id, a.user_id
   from public.authors a
   where a.status = 'approved'
   order by a.approved_at desc nulls last
   limit 1`,
);
if (!author.rows[0]) {
  console.error('no approved author');
  process.exit(1);
}
const { author_id, user_id } = author.rows[0];
const slug = `smoke-ch-${Date.now().toString(36)}`;

await client.query('begin');
try {
  // Impersonate writer for auth.uid() in security-definer RPCs
  await client.query(`select set_config('request.jwt.claim.sub', $1, true)`, [user_id]);
  await client.query(`select set_config('request.jwt.claim.role', 'authenticated', true)`);

  const work = await client.query(
    `insert into public.works(
       author_id, kind, title, slug, synopsis, status, rating, free_episode_count
     ) values ($1,'manga',$2,$3,'smoke', 'draft','general',1)
     returning id, status`,
    [author_id, `Smoke ${slug}`, slug],
  );
  const workId = work.rows[0].id;

  const ch = await client.query(
    `insert into public.chapters(
       work_id, number, title, description, pricing, coin_price, status, content_type,
       reading_format, page_count, follow_to_read
     ) values ($1,1,'Smoke ep','desc','free',0,'draft','manga','webtoon',0,false)
     returning id, status`,
    [workId],
  );
  const chapterId = ch.rows[0].id;
  const path = `${user_id}/${chapterId}/0001.webp`;

  await client.query(
    `insert into public.chapter_pages(chapter_id, page_number, storage_path)
     values ($1,1,$2)`,
    [chapterId, path],
  );
  await client.query(`update public.chapters set page_count = 1 where id = $1`, [chapterId]);

  const pub = await client.query(
    `select public.publish_chapter($1::uuid, null) as result`,
    [chapterId],
  );
  const afterCh = await client.query(
    `select status, page_count, publish_at from public.chapters where id = $1`,
    [chapterId],
  );
  const afterWork = await client.query(
    `select status, chapter_count from public.works where id = $1`,
    [workId],
  );
  const log = await client.query(
    `select summary from public.chapter_edit_log where chapter_id = $1 order by created_at`,
    [chapterId],
  );

  await client.query(`select public.hide_chapter($1::uuid)`, [chapterId]);
  const hidden = await client.query(`select status from public.chapters where id = $1`, [chapterId]);

  const meta = await client.query(
    `select public.writer_update_chapter($1,$2,$3,1,'free',0,'webtoon',false)`,
    [chapterId, 'Smoke ep edited', 'updated'],
  );
  const pages = await client.query(
    `select public.writer_set_chapter_pages($1, $2::text[])`,
    [chapterId, [path]],
  );

  console.log(JSON.stringify({
    ok: true,
    publish: pub.rows[0].result,
    chapter: afterCh.rows[0],
    work: afterWork.rows[0],
    edit_log: log.rows.map((r) => r.summary),
    hidden: hidden.rows[0].status,
    meta: meta.rows[0],
    pages: pages.rows[0],
  }, null, 2));

  // cleanup (no ON DELETE CASCADE on chapters.work_id)
  await client.query(`delete from public.chapter_edit_log where chapter_id = $1`, [chapterId]);
  await client.query(`delete from public.chapter_pages where chapter_id = $1`, [chapterId]);
  await client.query(`delete from public.chapters where id = $1`, [chapterId]);
  await client.query(`delete from public.works where id = $1`, [workId]);
  await client.query('commit');
  console.log('smoke-chapter-flow PASSED');
} catch (e) {
  await client.query('rollback');
  console.error('smoke-chapter-flow FAILED', e.message);
  process.exit(1);
} finally {
  await client.end();
}
