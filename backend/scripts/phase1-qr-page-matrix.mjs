/**
 * Phase 1 remaining: Qualified Reading matrix simulating reader-page signals.
 * Does not modify reading_progress UX / unlock / ranking logic.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const outPath = path.join(root, 'docs/twilight-phase1-screenshots/phase1-qr-page-matrix.json');
const results = [];
const stamp = Date.now();

function rec(name, status, detail = '') {
  results.push({ name, status, detail: String(detail).slice(0, 400) });
  console.log(`${status.padEnd(8)} ${name}${detail ? ` — ${detail}` : ''}`);
}

function uuid() {
  return crypto.randomUUID();
}

const client = new pg.Client({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });
await client.connect();

async function asOwner() {
  await client.query('reset role');
  await client.query(`select set_config('request.jwt.claim.sub', '', false)`);
}

async function asUser(userId) {
  await client.query('reset role');
  await client.query(`select set_config('request.jwt.claim.sub', $1, false)`, [userId]);
  await client.query(`select set_config('request.jwt.claim.role', 'authenticated', false)`);
  await client.query(`set role authenticated`);
}

async function withUser(userId, fn) {
  await client.query('begin');
  try {
    await client.query(`select set_config('request.jwt.claim.sub', $1, true)`, [userId]);
    await client.query(`select set_config('request.jwt.claim.role', 'authenticated', true)`);
    await client.query(`set local role authenticated`);
    const out = await fn();
    await client.query('commit');
    return out;
  } catch (e) {
    try { await client.query('rollback'); } catch { /* ignore */ }
    throw e;
  }
}

try {
  await asOwner();
  await client.query(`
    update public.collection_settings
    set qualified_reads_enabled = true,
        manga_threshold = 0.70,
        novel_threshold = 0.80,
        short_manga_pages = 3,
        short_novel_chars = 800,
        min_session_seconds_manga = 2,
        min_session_seconds_novel = 2,
        min_session_seconds_short = 1
    where singleton = true
  `);

  const reader = (await client.query(`
    select p.id::text
    from public.profiles p
    left join public.app_admins a on a.user_id = p.id
    where a.user_id is null
    order by p.created_at
    limit 1
  `)).rows[0];
  if (!reader) throw new Error('need reader profile');
  const readerId = reader.id;

  const author = (await client.query(`
    select id, user_id::text from public.authors where status='approved' and user_id is distinct from $1::uuid order by created_at limit 1
  `, [readerId])).rows[0];
  if (!author) throw new Error('need approved author');

  async function makeWork(opts) {
    const workId = uuid();
    const chapterId = uuid();
    const slug = `qr-${opts.kind}-${opts.origin}-${stamp}-${Math.floor(Math.random() * 1e6)}`;
    await asOwner();
    await client.query(`
      insert into public.works(
        id, author_id, kind, title, slug, status, published_at, price_full_work,
        completed, origin, category, tags
      )
      values (
        $1,$2,$3::public.work_kind,$4,$5,'published',now(),null,
        $6,$7,$8,$9::text[]
      )
    `, [
      workId, author.id, opts.kind, opts.title, slug,
      Boolean(opts.completed), opts.origin, opts.category, opts.tags,
    ]);
    await client.query(`
      insert into public.chapters(
        id, work_id, number, title, status, publish_at, coin_price, pricing, content_type
      ) values ($1,$2,1,$3,'published',now(),0,'free',$4::public.work_kind)
    `, [chapterId, workId, opts.chapterTitle || 'Ch1', opts.kind]);

    if (opts.kind === 'novel') {
      await client.query(`
        insert into public.chapter_contents(chapter_id, body)
        values ($1, $2)
        on conflict (chapter_id) do update set body = excluded.body
      `, [chapterId, opts.body || 'x'.repeat(opts.bodyLen || 2000)]);
    } else {
      const pages = opts.pages ?? 8;
      for (let i = 1; i <= pages; i++) {
        await client.query(`
          insert into public.chapter_pages(id, chapter_id, page_number, storage_path)
          values ($1,$2,$3,$4)
        `, [uuid(), chapterId, i, `qr-test/${slug}/${i}.jpg`]);
      }
    }
    return { workId, chapterId, slug };
  }

  async function setProgress(userId, workId, chapterId, position) {
    await asOwner();
    await client.query(`
      insert into public.reading_progress(user_id, work_id, chapter_id, position, updated_at)
      values ($1::uuid,$2::uuid,$3::uuid,$4,now())
      on conflict (user_id, work_id) do update
      set chapter_id = excluded.chapter_id,
          position = excluded.position,
          updated_at = now()
    `, [userId, workId, chapterId, position]);
  }

  async function ageSession(userId, chapterId, secondsAgo) {
    await asOwner();
    await client.query(`
      update public.reader_qualified_read_sessions
      set first_seen_at = now() - ($3::text || ' seconds')::interval
      where user_id = $1::uuid and chapter_id = $2::uuid
    `, [userId, chapterId, String(secondsAgo)]);
  }

  async function report(userId, chapterId, progress, signal) {
    return withUser(userId, async () => {
      const r = await client.query(
        `select public.report_qualified_read_progress($1::uuid, $2::numeric, $3) j`,
        [chapterId, progress, signal],
      );
      return r.rows[0].j;
    });
  }

  // 1) open then exit immediately
  {
    const w = await makeWork({ kind: 'manga', origin: 'original', title: `QR OpenExit ${stamp}`, category: 'action', tags: ['qr', 'open'] });
    await setProgress(readerId, w.workId, w.chapterId, 0.05);
    const open = await report(readerId, w.chapterId, 0.05, 'open');
    const hide = await report(readerId, w.chapterId, 0.05, 'hide');
    const rows = await client.query(`select count(*)::int n from public.reader_qualified_reads where user_id=$1::uuid and chapter_id=$2::uuid`, [readerId, w.chapterId]);
    rec('open then exit immediately does not qualify', rows.rows[0].n === 0 && hide.qualified === false ? 'PASS' : 'FAIL', JSON.stringify({ open, hide, n: rows.rows[0].n }));
  }

  // 2) qualify manga past threshold
  {
    const w = await makeWork({ kind: 'manga', origin: 'original', title: `QR MangaPass ${stamp}`, category: 'fantasy', tags: ['qr', 'pass'], pages: 10 });
    await setProgress(readerId, w.workId, w.chapterId, 0.2);
    await report(readerId, w.chapterId, 0.2, 'open');
    await ageSession(readerId, w.chapterId, 5);
    await setProgress(readerId, w.workId, w.chapterId, 0.85);
    const done = await report(readerId, w.chapterId, 0.85, 'threshold');
    const row = await client.query(`select * from public.reader_qualified_reads where user_id=$1::uuid and chapter_id=$2::uuid`, [readerId, w.chapterId]);
    rec('manga read past threshold qualifies', done.qualified === true && row.rowCount === 1 ? 'PASS' : 'FAIL', JSON.stringify(done));
  }

  // 3) re-read same chapter does not duplicate lifetime
  {
    const existing = await client.query(`
      select chapter_id::text, work_id::text from public.reader_qualified_reads
      where user_id=$1::uuid order by qualified_at desc limit 1
    `, [readerId]);
    const chapterId = existing.rows[0].chapter_id;
    const workId = existing.rows[0].work_id;
    const before = await client.query(`select count(*)::int n from public.reader_qualified_reads where user_id=$1::uuid and chapter_id=$2::uuid`, [readerId, chapterId]);
    await setProgress(readerId, workId, chapterId, 0.9);
    await ageSession(readerId, chapterId, 5);
    const again = await report(readerId, chapterId, 0.9, 'threshold');
    const after = await client.query(`select count(*)::int n from public.reader_qualified_reads where user_id=$1::uuid and chapter_id=$2::uuid`, [readerId, chapterId]);
    rec('re-read same chapter no lifetime duplicate', before.rows[0].n === 1 && after.rows[0].n === 1 && again.qualified === true ? 'PASS' : 'FAIL', `before=${before.rows[0].n} after=${after.rows[0].n}`);
  }

  // 4) resume from prior position
  {
    const w = await makeWork({ kind: 'novel', origin: 'original', title: `QR Resume ${stamp}`, category: 'romance', tags: ['qr', 'resume'], bodyLen: 2500 });
    await setProgress(readerId, w.workId, w.chapterId, 0.3);
    await report(readerId, w.chapterId, 0.3, 'open');
    await ageSession(readerId, w.chapterId, 5);
    const resume = await report(readerId, w.chapterId, 0.35, 'resume');
    await setProgress(readerId, w.workId, w.chapterId, 0.9);
    const done = await report(readerId, w.chapterId, 0.9, 'threshold');
    rec('resume then qualify novel', resume.accepted === true && done.qualified === true ? 'PASS' : 'FAIL', JSON.stringify({ resume, done }));
  }

  // 5) short chapter
  {
    const w = await makeWork({ kind: 'manga', origin: 'original', title: `QR Short ${stamp}`, category: 'comedy', tags: ['qr', 'short'], pages: 2 });
    await setProgress(readerId, w.workId, w.chapterId, 0.6);
    await report(readerId, w.chapterId, 0.2, 'open');
    await ageSession(readerId, w.chapterId, 3);
    await setProgress(readerId, w.workId, w.chapterId, 0.6);
    const done = await report(readerId, w.chapterId, 0.6, 'threshold');
    rec('short manga qualifies at short threshold', done.qualified === true ? 'PASS' : 'FAIL', JSON.stringify(done));
  }

  // 6) no-scroll chapter (1 page)
  {
    const w = await makeWork({ kind: 'manga', origin: 'original', title: `QR NoScroll ${stamp}`, category: 'slice-of-life', tags: ['qr', 'noscroll'], pages: 1 });
    await setProgress(readerId, w.workId, w.chapterId, 0.05);
    await report(readerId, w.chapterId, 0.05, 'open');
    await ageSession(readerId, w.chapterId, 3);
    await setProgress(readerId, w.workId, w.chapterId, 0.05);
    const touch2 = await report(readerId, w.chapterId, 0.05, 'hide');
    rec('no-scroll short manga qualifies with touches', touch2.qualified === true ? 'PASS' : 'FAIL', JSON.stringify(touch2));
  }

  // 7) multi-tab: concurrent reports same chapter — still 1 lifetime row
  {
    const w = await makeWork({ kind: 'novel', origin: 'original', title: `QR MultiTab ${stamp}`, category: 'drama', tags: ['qr', 'tabs'], bodyLen: 2200 });
    await setProgress(readerId, w.workId, w.chapterId, 0.9);
    await report(readerId, w.chapterId, 0.2, 'open');
    await ageSession(readerId, w.chapterId, 5);
    const [a, b] = await Promise.all([
      report(readerId, w.chapterId, 0.9, 'threshold'),
      report(readerId, w.chapterId, 0.91, 'threshold'),
    ]);
    const n = await client.query(`select count(*)::int n from public.reader_qualified_reads where user_id=$1::uuid and chapter_id=$2::uuid`, [readerId, w.chapterId]);
    rec('multi-tab concurrent reports one lifetime row', n.rows[0].n === 1 ? 'PASS' : 'FAIL', `n=${n.rows[0].n} a=${a.qualified} b=${b.qualified}`);
  }

  // 8) translation
  {
    const w = await makeWork({ kind: 'manga', origin: 'translation', title: `QR Translation ${stamp}`, category: 'action', tags: ['qr', 'tl'], pages: 8 });
    await setProgress(readerId, w.workId, w.chapterId, 0.85);
    await report(readerId, w.chapterId, 0.2, 'open');
    await ageSession(readerId, w.chapterId, 5);
    const done = await report(readerId, w.chapterId, 0.85, 'threshold');
    const row = await client.query(`select work_origin from public.reader_qualified_reads where user_id=$1::uuid and chapter_id=$2::uuid`, [readerId, w.chapterId]);
    rec('translation origin snapshot', done.qualified && row.rows[0]?.work_origin === 'translation' ? 'PASS' : 'FAIL', JSON.stringify(row.rows[0]));
  }

  // 9) original canvas
  {
    const w = await makeWork({ kind: 'manga', origin: 'original', title: `QR Canvas ${stamp}`, category: 'fantasy', tags: ['qr', 'canvas'], pages: 8 });
    await setProgress(readerId, w.workId, w.chapterId, 0.85);
    await report(readerId, w.chapterId, 0.2, 'open');
    await ageSession(readerId, w.chapterId, 5);
    const done = await report(readerId, w.chapterId, 0.85, 'threshold');
    const row = await client.query(`select work_origin from public.reader_qualified_reads where user_id=$1::uuid and chapter_id=$2::uuid`, [readerId, w.chapterId]);
    rec('original canvas origin snapshot', done.qualified && row.rows[0]?.work_origin === 'original' ? 'PASS' : 'FAIL', JSON.stringify(row.rows[0]));
  }

  // 10) multi-category work (category field is single in works — use tags + category; snapshot from resolve)
  {
    const w = await makeWork({
      kind: 'novel',
      origin: 'original',
      title: `QR MultiCat ${stamp}`,
      category: 'fantasy',
      tags: ['action', 'romance', 'qr-multicat'],
      bodyLen: 2400,
    });
    await setProgress(readerId, w.workId, w.chapterId, 0.9);
    await report(readerId, w.chapterId, 0.2, 'open');
    await ageSession(readerId, w.chapterId, 5);
    const done = await report(readerId, w.chapterId, 0.9, 'threshold');
    const row = await client.query(`
      select category_slugs, tags_normalized, qualification_rule_version
      from public.reader_qualified_reads
      where user_id=$1::uuid and chapter_id=$2::uuid
    `, [readerId, w.chapterId]);
    rec('category/tag snapshot + rule version present', done.qualified && row.rows[0]?.qualification_rule_version >= 1 ? 'PASS' : 'FAIL', JSON.stringify(row.rows[0]));
  }

  // 11) monthly period + re-read in new month
  {
    const existing = await client.query(`
      select chapter_id::text, work_id::text from public.reader_qualified_reads
      where user_id=$1::uuid order by qualified_at desc limit 1
    `, [readerId]);
    const chapterId = existing.rows[0].chapter_id;
    const workId = existing.rows[0].work_id;
    await asOwner();
    // simulate prior month period already exists; insert older period then re-qualify now
    await client.query(`
      insert into public.reader_qualified_read_periods(
        user_id, chapter_id, work_id, author_id, year, month, content_type, work_origin,
        category_ids, category_slugs, tags_normalized, first_qualified_at, last_read_at, read_count
      )
      select user_id, chapter_id, work_id, author_id, 2025, 10, content_type, work_origin,
             category_ids, category_slugs, tags_normalized, now() - interval '40 days', now() - interval '40 days', 1
      from public.reader_qualified_reads
      where user_id=$1::uuid and chapter_id=$2::uuid
      on conflict do nothing
    `, [readerId, chapterId]);
    const lifetimeBefore = await client.query(`select count(*)::int n from public.reader_qualified_reads where user_id=$1::uuid and chapter_id=$2::uuid`, [readerId, chapterId]);
    await setProgress(readerId, workId, chapterId, 0.95);
    await ageSession(readerId, chapterId, 5);
    await report(readerId, chapterId, 0.95, 'threshold');
    const lifetimeAfter = await client.query(`select count(*)::int n from public.reader_qualified_reads where user_id=$1::uuid and chapter_id=$2::uuid`, [readerId, chapterId]);
    const periods = await client.query(`
      select year, month, read_count from public.reader_qualified_read_periods
      where user_id=$1::uuid and chapter_id=$2::uuid
      order by year, month
    `, [readerId, chapterId]);
    rec(
      're-read new month keeps lifetime unique; period rows accumulate',
      lifetimeBefore.rows[0].n === 1 && lifetimeAfter.rows[0].n === 1 && periods.rowCount >= 2 ? 'PASS' : 'FAIL',
      JSON.stringify({ lifetime: lifetimeAfter.rows[0].n, periods: periods.rows }),
    );
  }

  // 12) hooks present on reader pages (static check)
  {
    const manga = fs.readFileSync(path.join(root, 'web/src/pages/ReadMangaPage.tsx'), 'utf8');
    const novel = fs.readFileSync(path.join(root, 'web/src/pages/ReadNovelPage.tsx'), 'utf8');
    rec('ReadMangaPage wires useQualifiedReadReporter', manga.includes('useQualifiedReadReporter') ? 'PASS' : 'FAIL');
    rec('ReadNovelPage wires useQualifiedReadReporter', novel.includes('useQualifiedReadReporter') ? 'PASS' : 'FAIL');
  }

  const summary = results.reduce((a, r) => {
    a[r.status] = (a[r.status] || 0) + 1;
    return a;
  }, {});
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, JSON.stringify({ generated_at: new Date().toISOString(), summary, results }, null, 2));
  console.log('\nSUMMARY', summary);
  console.log('Wrote', outPath);
  if ((summary.FAIL || 0) > 0) process.exitCode = 1;
} catch (e) {
  console.error(e);
  rec('fatal', 'FAIL', e.message);
  process.exitCode = 1;
} finally {
  await client.end();
}
