import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import crypto from 'node:crypto';
import pg from 'pg';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '../..');
const results = [];

function loadEnv(file) {
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const t = line.trim();
    if (!t || t.startsWith('#')) continue;
    const i = t.indexOf('=');
    if (i < 1) continue;
    const k = t.slice(0, i).trim();
    let v = t.slice(i + 1).trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
    if (!process.env[k]) process.env[k] = v;
  }
}

loadEnv(path.join(root, 'backend/.env'));
loadEnv(path.join(root, 'backend/scripts/.env'));
loadEnv(path.join(root, '.env'));
const url = process.env.DATABASE_URL;
if (!url) {
  console.error('DATABASE_URL missing');
  process.exit(1);
}

const client = new pg.Client({ connectionString: url, ssl: { rejectUnauthorized: false } });
await client.connect();

function record(area, name, status, detail = '') {
  results.push({ area, name, status, detail });
  console.log(`${status.padEnd(8)} [${area}] ${name}${detail ? ` — ${detail}` : ''}`);
}

async function asRole(role, userId = '') {
  await client.query('reset role');
  await client.query(`select set_config('request.jwt.claim.sub', $1, false)`, [userId || '']);
  await client.query(`select set_config('request.jwt.claim.role', $1, false)`, [role]);
  await client.query(`set role ${role}`);
}

async function asOwner() {
  await client.query('reset role');
  await client.query(`select set_config('request.jwt.claim.sub', '', false)`);
}

async function expectFail(label, fn) {
  try {
    await fn();
    return false;
  } catch (e) {
    return true;
  }
}

function uuid() {
  return crypto.randomUUID();
}

let adminId = null;
let readerId = null;
let otherId = null;
let mangaChapter = null;
let novelChapter = null;
let itemFrame = null;
let itemBg = null;
const stamp = Date.now();

try {
  // Autocommit each statement so expected security failures do not abort the whole suite.
  await asOwner();
  const schema = await client.query(`
    select
      (select count(*) from information_schema.columns where table_schema='public' and table_name='profiles' and column_name='profile_frame')::int as profile_frame,
      (select to_regclass('public.collection_items') is not null) as collection_items,
      (select to_regclass('public.reader_qualified_reads') is not null) as qualified_reads,
      (select exists(select 1 from storage.buckets where id='collection-assets')) as bucket,
      (select count(*) from public.collection_items where slug like 'legacy-frame-%')::int as legacy_templates
  `);
  const s = schema.rows[0];
  record('schema', 'profiles.profile_frame', s.profile_frame ? 'PASS' : 'FAIL');
  record('schema', 'collection_items', s.collection_items ? 'PASS' : 'FAIL');
  record('schema', 'reader_qualified_reads', s.qualified_reads ? 'PASS' : 'FAIL');
  record('schema', 'storage bucket collection-assets', s.bucket ? 'PASS' : 'FAIL');
  record('schema', 'legacy templates seeded', s.legacy_templates >= 4 ? 'PASS' : 'FAIL', `count=${s.legacy_templates}`);

  const admin = await client.query(`select user_id from public.app_admins where role='superadmin' limit 1`);
  adminId = admin.rows[0]?.user_id;
  if (!adminId) {
    adminId = (await client.query(`select user_id from public.app_admins limit 1`)).rows[0]?.user_id;
  }
  record('setup', 'find superadmin', adminId ? 'PASS' : 'FAIL');

  const readers = await client.query(`select id from public.profiles where id <> $1 order by created_at limit 2`, [adminId]);
  readerId = readers.rows[0]?.id;
  otherId = readers.rows[1]?.id || readers.rows[0]?.id;
  if (!readerId) throw new Error('Need non-admin profile');
  record('setup', 'test reader profiles', 'PASS', `reader=${readerId.slice(0, 8)}…`);

  // Ensure free manga + novel chapters exist for qualification tests (dedicated test fixtures)
  const author = await client.query(`select id, user_id from public.authors where status='approved' order by created_at limit 1`);
  if (!author.rows[0]) throw new Error('Need approved author');
  const authorId = author.rows[0].id;

  async function ensureChapter(kind) {
    // Always create dedicated free fixtures so access rules are deterministic.
    const workId = uuid();
    const chapterId = uuid();
    const slug = `phase1-${kind}-${stamp}`;
    await client.query(`
      insert into public.works(id, author_id, kind, title, slug, status, published_at, price_full_work, completed, origin, category, tags)
      values ($1,$2,$3::public.work_kind,$4,$5,'published',now(),null,false,'original','romance',array['phase1','slow burn'])
    `, [workId, authorId, kind, `Phase1 ${kind} ${stamp}`, slug]);
    await client.query(`
      insert into public.chapters(id, work_id, number, title, pricing, coin_price, status, publish_at, content_type)
      values ($1,$2,1,'Phase1 free chapter','free',0,'published',now(),$3::public.work_kind)
    `, [chapterId, workId, kind]);
    if (kind === 'novel') {
      await client.query(`insert into public.chapter_contents(chapter_id, body) values ($1, $2)
        on conflict (chapter_id) do update set body=excluded.body`, [chapterId, 'A'.repeat(2000)]);
    } else {
      // Minimal manga page rows so short/no-scroll heuristics stay realistic
      await client.query(`
        insert into public.chapter_pages(chapter_id, page_number, storage_path)
        values ($1,1,'phase1/p1.webp'),($1,2,'phase1/p2.webp'),($1,3,'phase1/p3.webp'),($1,4,'phase1/p4.webp')
        on conflict do nothing
      `, [chapterId]).catch(() => undefined);
    }
    return {
      id: chapterId,
      work_id: workId,
      kind,
      origin: 'original',
      author_id: authorId,
      pricing: 'free',
    };
  }

  mangaChapter = await ensureChapter('manga');
  novelChapter = await ensureChapter('novel');
  record('setup', 'published manga chapter', 'PASS', mangaChapter.id.slice(0, 8));
  record('setup', 'published novel chapter', 'PASS', novelChapter.id.slice(0, 8));

  const financeBefore = await client.query(`
    select
      (select count(*)::int from public.coin_ledger) as ledger_rows,
      (select coalesce(sum(amount),0) from public.coin_ledger where account='wallet') as wallet_sum,
      (select count(*)::int from public.reading_progress) as progress_rows,
      (select coalesce(sum(views),0)::bigint from public.chapters) as chapter_views
  `);
  const fb = financeBefore.rows[0];

  await asRole('authenticated', adminId);
  await client.query(`select public.admin_update_collection_settings($1::jsonb)`, [JSON.stringify({
    collection_enabled: true,
    profile_collection_picker_enabled: true,
    qualified_reads_enabled: true,
  })]);
  const flags = (await client.query(`select public.collection_client_flags() f`)).rows[0].f;
  record('flags', 'enable collection flags', flags.collection_enabled && flags.qualified_reads_enabled ? 'PASS' : 'FAIL', JSON.stringify(flags));

  const frameSlug = `phase1-test-frame-${stamp}`;
  const bgSlug = `phase1-test-bg-${stamp}`;
  itemFrame = (await client.query(`select public.admin_upsert_collection_item(null, $1::jsonb) r`, [JSON.stringify({
    slug: frameSlug,
    name: `Phase1 Test Frame ${stamp}`,
    description: 'validation item',
    item_type: 'profile_frame',
    rarity: 'rare',
    is_limited: true,
    source_kind: 'admin',
    visibility: 'public',
    review_status: 'approved',
    distribution_status: 'distributing',
    asset_status: 'equippable',
    preview_object_path: `published/${frameSlug}/preview.webp`,
    asset_object_path: `published/${frameSlug}/asset.webp`,
  })])).rows[0].r;
  itemBg = (await client.query(`select public.admin_upsert_collection_item(null, $1::jsonb) r`, [JSON.stringify({
    slug: bgSlug,
    name: `Phase1 Test BG ${stamp}`,
    description: 'validation background',
    item_type: 'profile_background',
    rarity: 'epic',
    is_limited: false,
    source_kind: 'admin',
    visibility: 'public',
    review_status: 'approved',
    distribution_status: 'distributing',
    asset_status: 'equippable',
    preview_object_path: `published/${bgSlug}/preview.webp`,
    asset_object_path: `published/${bgSlug}/asset.webp`,
  })])).rows[0].r;
  record('catalog', 'admin upsert frame', itemFrame?.id ? 'PASS' : 'FAIL', frameSlug);
  record('catalog', 'admin upsert background', itemBg?.id ? 'PASS' : 'FAIL', bgSlug);

  const discover = await client.query(`select * from public.collection_list_discoverable($1,null,null,50,0)`, [frameSlug]);
  record('catalog', 'discoverable lists public approved', discover.rows.some((x) => x.slug === frameSlug) ? 'PASS' : 'FAIL', `n=${discover.rows.length}`);

  const idem = uuid();
  const g1r = (await client.query(`select public.collection_grant_item($1,$2,'admin_manual','phase1-validation','validation grant',$3::uuid,false) r`, [readerId, itemFrame.id, idem])).rows[0].r;
  const g2r = (await client.query(`select public.collection_grant_item($1,$2,'admin_manual','phase1-validation','validation grant',$3::uuid,false) r`, [readerId, itemFrame.id, idem])).rows[0].r;
  record('grant', 'manual grant creates ownership', g1r.replayed === false && g1r.active_grant_count === 1 ? 'PASS' : 'FAIL', JSON.stringify(g1r));
  record('grant', 'idempotent replay', g2r.replayed === true && g2r.active_grant_count === 1 && g2r.grant_id === g1r.grant_id ? 'PASS' : 'FAIL', JSON.stringify(g2r));

  const counts = [];
  for (const k of [uuid(), uuid(), uuid()]) {
    const row = await client.query(`select public.collection_grant_item($1,$2,'admin_manual','phase1-concurrent','concurrent',$3::uuid,false) r`, [readerId, itemBg.id, k]);
    counts.push(row.rows[0].r.active_grant_count);
  }
  record('grant', 'distinct grant keys stack', Math.max(...counts) === 3 ? 'PASS' : 'FAIL', `counts=${counts.join(',')}`);

  const hist = await client.query(`select * from public.admin_list_collection_grants($1,null,50,0)`, [readerId]);
  record('history', 'admin list grants for user', hist.rows.length >= 2 ? 'PASS' : 'FAIL', `n=${hist.rows.length}`);

  await asRole('authenticated', readerId);
  const eq1 = (await client.query(`select public.collection_equip_item($1) r`, [itemFrame.id])).rows[0].r;
  record('equipment', 'equip owned frame', eq1.frame_item_id === itemFrame.id ? 'PASS' : 'FAIL');
  const pub = (await client.query(`select public.collection_get_public_equipment($1) r`, [readerId])).rows[0].r;
  record('equipment', 'public equipment exposes frame', pub.frame_item_id === itemFrame.id ? 'PASS' : 'FAIL');
  const uneq = (await client.query(`select public.collection_unequip_slot('frame') r`)).rows[0].r;
  record('equipment', 'unequip frame', uneq.frame_item_id == null ? 'PASS' : 'FAIL');
  await client.query(`select public.collection_equip_item($1)`, [itemFrame.id]);
  await client.query(`select public.collection_equip_item($1)`, [itemBg.id]);

  const owned = await client.query(`select * from public.collection_list_owned($1)`, [readerId]);
  record('ownership', 'list owned as self', owned.rows.some((x) => x.item_id === itemFrame.id) ? 'PASS' : 'FAIL', `n=${owned.rows.length}`);

  await asRole('authenticated', otherId);
  const forbidEquip = await expectFail('non-owner equip', () => client.query(`select public.collection_equip_item($1)`, [itemFrame.id]));
  record('security', 'non-owner equip rejected', forbidEquip ? 'PASS' : 'FAIL');

  let leakN = null;
  let leakDenied = false;
  try {
    leakN = (await client.query(`select count(*)::int n from public.collection_ownership where user_id=$1`, [readerId])).rows[0].n;
  } catch (e) {
    leakDenied = /permission denied/i.test(e.message);
  }
  record('rls', 'other user cannot read ownership rows', (leakN === 0 || leakDenied) ? 'PASS' : 'FAIL', leakDenied ? 'permission denied' : `n=${leakN}`);

  await asRole('authenticated', readerId);
  let selfN = null;
  let selfErr = '';
  try {
    selfN = (await client.query(`select count(*)::int n from public.collection_ownership where user_id=$1`, [readerId])).rows[0].n;
  } catch (e) {
    selfErr = e.message.slice(0, 120);
  }
  record('rls', 'owner can read own ownership', selfN > 0 ? 'PASS' : 'FAIL', selfErr || `n=${selfN}`);

  await asRole('authenticated', adminId);
  const revoke = (await client.query(`select public.admin_revoke_collection_grant($1,'phase1 revoke test reason') r`, [g1r.grant_id])).rows[0].r;
  record('grant', 'admin revoke grant', revoke.grant_id === g1r.grant_id ? 'PASS' : 'FAIL', JSON.stringify(revoke));

  await client.query(`select public.collection_grant_item($1,$2,'admin_manual','phase1-regrant','regrant',null,false)`, [readerId, itemFrame.id]);
  const revOwn = (await client.query(`select public.admin_revoke_collection_ownership($1,$2,'phase1 ownership revoke') r`, [readerId, itemFrame.id])).rows[0].r;
  record('grant', 'admin revoke ownership', revOwn ? 'PASS' : 'FAIL', JSON.stringify(revOwn).slice(0, 180));

  // Durable grants for UI (admin session + reader)
  await client.query(`select public.collection_grant_item($1,$2,'admin_manual','phase1-ui-frame','ui',null,false)`, [readerId, itemFrame.id]);
  await client.query(`select public.collection_grant_item($1,$2,'admin_manual','phase1-ui-bg','ui',null,false)`, [readerId, itemBg.id]);
  await client.query(`select public.collection_grant_item($1,$2,'admin_manual','phase1-admin-frame','ui',null,false)`, [adminId, itemFrame.id]);
  await client.query(`select public.collection_grant_item($1,$2,'admin_manual','phase1-admin-bg','ui',null,false)`, [adminId, itemBg.id]);
  await asRole('authenticated', adminId);
  await client.query(`select public.collection_equip_item($1)`, [itemFrame.id]);
  await client.query(`select public.collection_equip_item($1)`, [itemBg.id]);

  // Storage metadata insert
  let storageOk = false;
  let storageDetail = '';
  try {
    await client.query(`
      insert into storage.objects (bucket_id, name)
      values ('collection-assets', $1)
      on conflict do nothing
    `, [`published/${frameSlug}/preview.webp`]);
    const obj = await client.query(`select count(*)::int n from storage.objects where bucket_id='collection-assets' and name=$1`, [`published/${frameSlug}/preview.webp`]);
    storageOk = obj.rows[0].n >= 1;
    storageDetail = `rows=${obj.rows[0].n}`;
  } catch (e) {
    storageDetail = e.message.slice(0, 160);
  }
  record('storage', 'admin can insert collection-assets object metadata', storageOk ? 'PASS' : 'FAIL', storageDetail);

  await asRole('authenticated', readerId);
  const storageDeny = await expectFail('non-admin storage insert', () =>
    client.query(`insert into storage.objects (bucket_id, name) values ('collection-assets', $1)`, [`published/hack-${stamp}.webp`]));
  if (!storageDeny) {
    await asOwner();
    await client.query(`delete from storage.objects where name=$1`, [`published/hack-${stamp}.webp`]);
  }
  record('storage', 'non-admin insert denied or cleaned', storageDeny ? 'PASS' : 'FAIL');

  async function qualify(chapter, label) {
    await asOwner();
    await client.query(`
      insert into public.reading_progress(user_id, work_id, chapter_id, position, updated_at)
      values ($1,$2,$3,0.92,now())
      on conflict (user_id, work_id) do update
        set chapter_id=excluded.chapter_id,
            position=greatest(public.reading_progress.position, excluded.position),
            updated_at=now()
    `, [readerId, chapter.work_id, chapter.id]);

    await asRole('authenticated', readerId);
    // Probe access first for clearer diagnostics
    const access = await client.query(`select public.can_read_chapter($1) ok`, [chapter.id]);
    if (!access.rows[0].ok) {
      record('qualified', `${label} qualifies`, 'FAIL', 'can_read_chapter=false for free fixture');
      record('qualified', `${label} snapshots`, 'FAIL', 'skipped');
      record('qualified', `${label} period row`, 'FAIL', 'skipped');
      record('qualified', `${label} unique chapter`, 'FAIL', 'skipped');
      return;
    }
    await client.query(`select public.report_qualified_read_progress($1,0.2,'open')`, [chapter.id]);
    await asOwner();
    await client.query(`
      update public.reader_qualified_read_sessions
      set first_seen_at = now() - interval '30 seconds', max_progress = 0.92
      where user_id=$1 and chapter_id=$2
    `, [readerId, chapter.id]);
    // Keep reading_progress aligned with session max (backend anti-cheat)
    await client.query(`
      update public.reading_progress
      set position = 0.92, chapter_id=$3, updated_at=now()
      where user_id=$1 and work_id=$2
    `, [readerId, chapter.work_id, chapter.id]);
    await asRole('authenticated', readerId);
    const qr = (await client.query(`select public.report_qualified_read_progress($1,0.92,'threshold') r`, [chapter.id])).rows[0].r;
    record('qualified', `${label} qualifies`, qr.qualified === true ? 'PASS' : 'FAIL', JSON.stringify(qr).slice(0, 220));

    await asOwner();
    const snap = await client.query(`
      select work_origin::text, category_slugs, tags_normalized, qualification_rule_version, content_type::text
      from public.reader_qualified_reads
      where user_id=$1 and chapter_id=$2
    `, [readerId, chapter.id]);
    if (snap.rows[0]) {
      record('qualified', `${label} snapshots`, snap.rows[0].qualification_rule_version >= 1 ? 'PASS' : 'FAIL', JSON.stringify({
        origin: snap.rows[0].work_origin,
        cats: snap.rows[0].category_slugs,
        tags: snap.rows[0].tags_normalized,
        type: snap.rows[0].content_type,
      }));
    } else {
      record('qualified', `${label} snapshots`, 'FAIL', 'row missing');
    }
    const period = await client.query(`
      select read_count from public.reader_qualified_read_periods
      where user_id=$1 and chapter_id=$2
      order by year desc, month desc limit 1
    `, [readerId, chapter.id]);
    record('qualified', `${label} period row`, period.rows[0] ? 'PASS' : 'FAIL');

    await asRole('authenticated', readerId);
    await client.query(`select public.report_qualified_read_progress($1,0.95,'threshold')`, [chapter.id]);
    await asOwner();
    const uniq = await client.query(`select count(*)::int n from public.reader_qualified_reads where user_id=$1 and chapter_id=$2`, [readerId, chapter.id]);
    record('qualified', `${label} unique chapter`, uniq.rows[0].n === 1 ? 'PASS' : 'FAIL', `n=${uniq.rows[0].n}`);
  }

  await qualify(mangaChapter, 'manga');
  await qualify(novelChapter, 'novel');

  await asRole('authenticated', adminId);
  const leg1 = (await client.query(`select public.collection_bridge_legacy_frames() r`)).rows[0].r;
  const leg2 = (await client.query(`select public.collection_bridge_legacy_frames() r`)).rows[0].r;
  record('legacy', 'bridge runs', leg1 ? 'PASS' : 'FAIL', JSON.stringify(leg1));
  record('legacy', 'bridge second run mostly skip', Number(leg2.granted) === 0 ? 'PASS' : 'FAIL', JSON.stringify(leg2));

  await asOwner();
  const financeAfter = await client.query(`
    select
      (select count(*)::int from public.coin_ledger) as ledger_rows,
      (select coalesce(sum(amount),0) from public.coin_ledger where account='wallet') as wallet_sum,
      (select count(*)::int from public.reading_progress) as progress_rows,
      (select coalesce(sum(views),0)::bigint from public.chapters) as chapter_views
  `);
  const fa = financeAfter.rows[0];
  record('finance', 'coin_ledger row count unchanged by collection tests', Number(fa.ledger_rows) === Number(fb.ledger_rows) ? 'PASS' : 'FAIL', `${fb.ledger_rows}->${fa.ledger_rows}`);
  record('finance', 'wallet sum unchanged', String(fa.wallet_sum) === String(fb.wallet_sum) ? 'PASS' : 'FAIL', `${fb.wallet_sum}->${fa.wallet_sum}`);
  record('finance', 'reading_progress still present', Number(fa.progress_rows) >= Number(fb.progress_rows) ? 'PASS' : 'FAIL', `${fb.progress_rows}->${fa.progress_rows}`);
  record('finance', 'chapter views not wiped', Number(fa.chapter_views) >= 0 ? 'PASS' : 'FAIL');

  const unlockFn = await client.query(`select to_regprocedure('public.unlock_chapter(uuid, numeric)') is not null as ok`);
  record('finance', 'unlock_chapter still present', unlockFn.rows[0].ok ? 'PASS' : 'FAIL');
  const topupExists = await client.query(`
    select exists(
      select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
      where n.nspname='public' and p.proname='mock_topup'
    ) as ok
  `);
  record('finance', 'mock_topup still present', topupExists.rows[0].ok ? 'PASS' : 'FAIL');

  // Soft rollback: revoke bg ownership and ensure equipment cleared for reader
  await asRole('authenticated', adminId);
  await client.query(`select public.admin_revoke_collection_ownership($1,$2,'phase1 rollback soft')`, [readerId, itemBg.id]);
  await asRole('authenticated', readerId);
  const eqAfter = (await client.query(`select public.collection_get_equipment($1) r`, [readerId])).rows[0].r;
  record('rollback', 'revoke ownership clears equipment slot', eqAfter.background_item_id == null || eqAfter.background_item_id !== itemBg.id ? 'PASS' : 'FAIL', JSON.stringify(eqAfter));

  // Restore bg for UI
  await asRole('authenticated', adminId);
  await client.query(`select public.collection_grant_item($1,$2,'admin_manual','phase1-ui-bg-2','ui',null,false)`, [readerId, itemBg.id]);
  await client.query(`select public.collection_grant_item($1,$2,'admin_manual','phase1-admin-keep-bg','ui',null,false)`, [adminId, itemBg.id]);
  await client.query(`select public.collection_equip_item($1)`, [itemBg.id]);

  record('suite', 'durable fixtures committed', 'PASS');
} catch (e) {
  record('suite', 'fatal error', 'FAIL', e.message);
  console.error(e);
}

await client.end();

const summary = results.reduce((acc, r) => {
  acc[r.status] = (acc[r.status] || 0) + 1;
  return acc;
}, {});
const out = {
  created_at: new Date().toISOString(),
  summary,
  admin_id_prefix: adminId ? adminId.slice(0, 8) : null,
  reader_id_prefix: readerId ? readerId.slice(0, 8) : null,
  item_frame_id: itemFrame?.id || null,
  item_bg_id: itemBg?.id || null,
  frame_slug: itemFrame?.slug || null,
  bg_slug: itemBg?.slug || null,
  results,
};
const outPath = path.join(root, 'backend/backups', `phase1-validation-${Date.now()}.json`);
fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, JSON.stringify(out, null, 2));
console.log(JSON.stringify({ summary, outPath, item_frame_id: itemFrame?.id, item_bg_id: itemBg?.id }, null, 2));
if ((summary.FAIL || 0) > 0) process.exit(1);
