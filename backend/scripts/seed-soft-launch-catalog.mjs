/**
 * Minimal published novel + paid chapters so soft-launch finance can be exercised.
 * Usage: DATABASE_URL=postgresql://... node backend/scripts/seed-soft-launch-catalog.mjs
 */
import pg from 'pg';

if (!process.env.DATABASE_URL) {
  console.error('DATABASE_URL missing');
  process.exit(1);
}

const client = new pg.Client({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false },
  connectionTimeoutMillis: 20000,
});

await client.connect();

const author = (await client.query(
  `select id, display_name from public.authors where status = 'approved' order by created_at nulls last, display_name limit 1`,
)).rows[0];
if (!author) throw new Error('No approved author');

const slug = 'soft-launch-demo';
const existing = await client.query(`select id from public.works where slug = $1`, [slug]);
let workId = existing.rows[0]?.id;

if (!workId) {
  const ins = await client.query(
    `insert into public.works(
       author_id, kind, title, slug, synopsis, status, published_at,
       free_episode_count, author_name, chapter_count, is_example_data, featured, popular, is_new
     ) values (
       $1, 'novel', 'นิยาย Soft-launch Demo', $2,
       'เรื่องทดสอบปลดล็อก Gold → Diamond ตามระดับนักแปล (ตัวอย่าง soft-launch)',
       'published', now(), 1, $3, 3, true, true, true, true
     ) returning id`,
    [author.id, slug, author.display_name],
  );
  workId = ins.rows[0].id;
} else {
  await client.query(
    `update public.works set status='published', published_at=coalesce(published_at, now()),
       free_episode_count=1, chapter_count=3, featured=true, popular=true
     where id=$1`,
    [workId],
  );
}

const chapters = [
  { number: 1, title: 'ตอนฟรีแนะนำ', pricing: 'free', price: 0, body: 'ตอนฟรีสำหรับทดสอบ soft-launch\n\nอ่านได้โดยไม่ใช้ Gold' },
  { number: 2, title: 'ตอนเสียเงิน 5 Gold', pricing: 'coin', price: 5, body: 'เนื้อหาเสียเงิน · ปลดล็อกด้วย 5 Gold\n\nค่าธรรมเนียมคิดตามระดับนักแปล' },
  { number: 3, title: 'ตอนเสียเงิน 10 Gold', pricing: 'coin', price: 10, body: 'เนื้อหาเสียเงิน · ปลดล็อกด้วย 10 Gold\n\nใช้ทดสอบ promote ยอดเดือน' },
];

for (const ch of chapters) {
  const row = await client.query(
    `insert into public.chapters(
       work_id, number, title, pricing, coin_price, status, publish_at, content_type
     ) values ($1,$2,$3,$4::public.pricing_kind,$5,'published', now(), 'novel')
     on conflict (work_id, number) do update set
       title=excluded.title, pricing=excluded.pricing, coin_price=excluded.coin_price,
       status='published', publish_at=coalesce(public.chapters.publish_at, now())
     returning id`,
    [workId, ch.number, ch.title, ch.pricing, ch.price],
  );
  const chapterId = row.rows[0].id;
  await client.query(
    `insert into public.chapter_contents(chapter_id, body)
     values ($1,$2)
     on conflict (chapter_id) do update set body=excluded.body`,
    [chapterId, ch.body],
  );
}

const paid = await client.query(
  `select count(*)::int n from public.chapters where work_id=$1 and pricing='coin' and coin_price>0 and status='published'`,
  [workId],
);
console.log({
  work_id: workId,
  slug,
  author_id: author.id,
  author: author.display_name,
  paid_chapters: paid.rows[0].n,
});
console.log('seed-soft-launch-catalog ok');
await client.end();
