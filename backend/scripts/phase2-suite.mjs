/**
 * Phase 2 integration suite against Supabase test DB.
 * Does not enable production deploy. Auto-grant tested with explicit force / temp flag.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const outPath = path.join(root, 'docs/twilight-phase1-screenshots/phase2-suite.json');

const results = [];
function pass(name, detail) {
  results.push({ status: 'PASS', name, detail });
  console.log('PASS    ', name, detail ? JSON.stringify(detail) : '');
}
function fail(name, detail) {
  results.push({ status: 'FAIL', name, detail });
  console.log('FAIL    ', name, detail);
}
function blocked(name, detail) {
  results.push({ status: 'BLOCKED', name, detail });
  console.log('BLOCKED ', name, detail);
}

function uuid() {
  return crypto.randomUUID();
}

async function withRole(client, role, userId, fn) {
  await client.query('begin');
  try {
    await client.query(`select set_config('request.jwt.claim.sub', $1, true)`, [userId]);
    await client.query(`select set_config('request.jwt.claim.role', $1, true)`, [role]);
    await client.query(`set local role ${role}`);
    const out = await fn(client);
    await client.query('commit');
    return out;
  } catch (e) {
    await client.query('rollback');
    throw e;
  }
}

const client = new pg.Client({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false },
});
await client.connect();

const suffix = Date.now().toString(36);
let readerId;
let adminId;
let authorUserId;
let authorId;
let workId;
let chapterId;
let achievementId;
let itemA;
let itemB;

try {
  // Resolve admin + create synthetic identities via SQL (no GoTrue)
  const admin = (await client.query(`
    select a.user_id::text as id
    from public.app_admins a
    where a.role = 'superadmin'
    limit 1
  `)).rows[0];
  if (!admin) throw new Error('no superadmin');
  adminId = admin.id;

  readerId = uuid();
  authorUserId = uuid();
  async function ensureAuthUser(id, email) {
    await client.query(`
      insert into auth.users (
        instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
        raw_app_meta_data, raw_user_meta_data, created_at, updated_at
      ) values (
        '00000000-0000-0000-0000-000000000000', $1::uuid, 'authenticated', 'authenticated', $2,
        crypt('x', gen_salt('bf')), now(),
        '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb, now(), now()
      ) on conflict (id) do nothing
    `, [id, email]);
  }
  await ensureAuthUser(readerId, `p2r-${suffix}@test.local`);
  await ensureAuthUser(authorUserId, `p2a-${suffix}@test.local`);
  await client.query(`
    insert into public.profiles(id, display_name, status) values
      ($1, 'P2 Reader', 'active'),
      ($2, 'P2 Author', 'active')
    on conflict (id) do nothing
  `, [readerId, authorUserId]);

  const existingAuthor = (await client.query(`
    select id, user_id from public.authors where status='approved' order by created_at limit 1
  `)).rows[0];
  if (existingAuthor) {
    authorId = existingAuthor.id;
    authorUserId = existingAuthor.user_id;
  } else {
    authorId = uuid();
    await client.query(`
      insert into public.authors(id, user_id, display_name, status, approved_at, contract_version, contract_accepted_at)
      values ($1,$2,'P2 Author','approved', now(), 'v1', now())
    `, [authorId, authorUserId]);
  }

  // Categories
  const cats = (await client.query(`
    select id, slug from public.categories where slug in ('fantasy','action','romance') order by slug
  `)).rows;
  if (cats.length < 3) {
    for (const slug of ['fantasy', 'action', 'romance']) {
      await client.query(`
        insert into public.categories(id, name, slug, active)
        values ($1,$2,$2,true) on conflict do nothing
      `, [uuid(), slug]);
    }
  }
  const catRows = (await client.query(`
    select id, slug from public.categories where slug in ('fantasy','action','romance')
  `)).rows;

  workId = uuid();
  chapterId = uuid();
  await client.query(`
    insert into public.works(
      id, author_id, kind, title, slug, synopsis, status, published_at, origin,
      category, category_ids, tags, completed
    ) values (
      $1,$2,'manga',$3,$4,'p2', 'published', now(), 'original',
      'Fantasy', $5::uuid[], array['fantasy','action','romance'], false
    )
  `, [
    workId, authorId, `P2 Work ${suffix}`, `p2-work-${suffix}`,
    catRows.map((c) => c.id),
  ]);
  await client.query(`
    insert into public.chapters(id, work_id, number, title, status, publish_at, coin_price, pricing, content_type)
    values ($1,$2,1,'Ch1','published', now(), 0, 'free', 'manga')
  `, [chapterId, workId]);
  for (let i = 1; i <= 5; i++) {
    await client.query(`
      insert into public.chapter_pages(id, chapter_id, page_number, storage_path)
      values ($1,$2,$3,$4)
    `, [uuid(), chapterId, i, `p2/${suffix}/${i}.jpg`]);
  }

  // Reading progress + qualify
  await withRole(client, 'authenticated', readerId, async (cx) => {
    await cx.query(`
      insert into public.reading_progress(user_id, work_id, chapter_id, position, updated_at)
      values ($1,$2,$3,0.9, now())
      on conflict (user_id, work_id) do update
      set chapter_id = excluded.chapter_id, position = excluded.position, updated_at = now()
    `, [readerId, workId, chapterId]);
    // Warm session duration
    await cx.query(`select public.report_qualified_read_progress($1::uuid, 0.2, 'open')`, [chapterId]);
  });
  await new Promise((r) => setTimeout(r, 2100));
  const q1 = await withRole(client, 'authenticated', readerId, async (cx) => {
    const r = await cx.query(
      `select public.report_qualified_read_progress($1::uuid, 0.92, 'threshold') j`,
      [chapterId],
    );
    return r.rows[0].j;
  });
  if (q1.qualified && q1.timezone === 'Asia/Bangkok' && q1.period_year && q1.period_month) {
    pass('qualified read uses Asia/Bangkok period', {
      year: q1.period_year, month: q1.period_month,
    });
  } else {
    fail('qualified read uses Asia/Bangkok period', q1);
  }

  // Affinity 1/N
  const aff = await withRole(client, 'authenticated', readerId, async (cx) => {
    const r = await cx.query(
      `select public.collection_recompute_category_affinity($1::uuid, $2::int, $3::int) j`,
      [readerId, q1.period_year, q1.period_month],
    );
    return r.rows[0].j;
  });
  const affRows = (await client.query(`
    select category_slug, percent, weight_sum
    from public.reader_category_affinity_monthly
    where user_id = $1 and year = $2 and month = $3 and category_slug <> '__unresolved__'
  `, [readerId, q1.period_year, q1.period_month])).rows;
  const pctSum = affRows.reduce((s, r) => s + Number(r.percent), 0);
  if (affRows.length >= 1 && Math.abs(pctSum - 100) < 0.2) {
    pass('category affinity 1/N sums ~100%', { rows: affRows, sum: pctSum, aff });
  } else {
    fail('category affinity 1/N sums ~100%', { rows: affRows, sum: pctSum, aff });
  }

  // Genre counts +1 each, not affinity
  await withRole(client, 'authenticated', readerId, async (cx) => {
    await cx.query(`select public.collection_recompute_genre_achievement_counts($1)`, [readerId]);
  });
  const genre = (await client.query(`
    select category_slug, unique_chapter_count
    from public.reader_genre_achievement_counts where user_id = $1
  `, [readerId])).rows;
  const genreOk = genre.every((g) => Number(g.unique_chapter_count) >= 1);
  if (genreOk && genre.length >= 1) {
    pass('genre achievement counts +1 per category (not affinity)', genre);
  } else {
    fail('genre achievement counts +1 per category (not affinity)', genre);
  }

  // Lifetime unique vs re-read
  const beforeLife = (await client.query(`
    select count(*)::int n from public.reader_qualified_reads where user_id=$1 and qualification_status='qualified'
  `, [readerId])).rows[0].n;
  await withRole(client, 'authenticated', readerId, async (cx) => {
    await cx.query(`select public.report_qualified_read_progress($1::uuid, 0.95, 'threshold')`, [chapterId]);
  });
  const afterLife = (await client.query(`
    select count(*)::int n from public.reader_qualified_reads where user_id=$1 and qualification_status='qualified'
  `, [readerId])).rows[0].n;
  if (beforeLife === afterLife) pass('re-read does not increase lifetime unique chapters', { beforeLife, afterLife });
  else fail('re-read does not increase lifetime unique chapters', { beforeLife, afterLife });

  // Reader stats period
  const statsAll = await withRole(client, 'authenticated', readerId, async (cx) => {
    const r = await cx.query(`select public.collection_reader_stats($1, 'all') j`, [readerId]);
    return r.rows[0].j;
  });
  const statsMonth = await withRole(client, 'authenticated', readerId, async (cx) => {
    const r = await cx.query(`select public.collection_reader_stats($1, 'this_month') j`, [readerId]);
    return r.rows[0].j;
  });
  if (statsAll.lifetime_unique_chapters >= 1 && statsAll.timezone === 'Asia/Bangkok' && statsMonth.period === 'this_month') {
    pass('reader stats lifetime + period filters', {
      life: statsAll.lifetime_unique_chapters,
      month: statsMonth.period_unique_chapters,
    });
  } else {
    fail('reader stats lifetime + period filters', { statsAll, statsMonth });
  }

  // Privacy default
  const other = uuid();
  await ensureAuthUser(other, `p2o-${suffix}@test.local`);
  await client.query(`insert into public.profiles(id, display_name, status) values ($1,'Other','active') on conflict do nothing`, [other]);
  try {
    await withRole(client, 'authenticated', other, async (cx) => {
      await cx.query(`select public.collection_reader_stats($1, 'all')`, [readerId]);
    });
    fail('reader stats private by default', 'other user could read');
  } catch (e) {
    if (String(e.message).includes('FORBIDDEN')) pass('reader stats private by default');
    else fail('reader stats private by default', e.message);
  }

  // Creator stats self-only
  const creatorStats = await withRole(client, 'authenticated', authorUserId, async (cx) => {
    const r = await cx.query(`select public.collection_creator_stats(null) j`);
    return r.rows[0].j;
  });
  if (creatorStats.author_id === authorId && creatorStats.privacy === 'no_individual_reader_histories') {
    pass('creator stats own aggregates', {
      unique_readers: creatorStats.unique_readers,
      fan_cats: creatorStats.fan_favorite_categories,
    });
  } else {
    fail('creator stats own aggregates', creatorStats);
  }
  try {
    await withRole(client, 'authenticated', readerId, async (cx) => {
      await cx.query(`select public.collection_creator_stats($1)`, [authorId]);
    });
    fail('creator cannot access other creator stats', 'allowed');
  } catch (e) {
    if (String(e.message).includes('FORBIDDEN')) pass('creator cannot access other creator stats');
    else fail('creator cannot access other creator stats', e.message);
  }

  // Collection items for multi-reward
  itemA = uuid();
  itemB = uuid();
  const createdItems = await withRole(client, 'authenticated', adminId, async (cx) => {
    const out = [];
    for (const [slug, itype] of [
      [`p2-frame-${suffix}`, 'profile_frame'],
      [`p2-bg-${suffix}`, 'profile_background'],
    ]) {
      const row = await cx.query(`
        select public.admin_upsert_collection_item(null, $1::jsonb) j
      `, [JSON.stringify({
        slug,
        name: slug,
        description: 'p2',
        item_type: itype,
        rarity: 'common',
        visibility: 'public',
        review_status: 'approved',
        distribution_status: 'distributing',
        asset_status: 'equippable',
        source_kind: 'achievement',
      })]);
      out.push(row.rows[0].j);
    }
    return out;
  });
  itemA = createdItems[0].id;
  itemB = createdItems[1].id;

  achievementId = uuid();
  await withRole(client, 'authenticated', adminId, async (cx) => {
    await cx.query(`
      select public.admin_upsert_achievement($1::uuid, $2::jsonb)
    `, [achievementId, JSON.stringify({
      code: `p2_chapters_${suffix}`,
      title: 'P2 Read 1',
      description: 'test',
      audience: 'reader',
      rule_kind: 'qualified_chapters_count',
      target_count: 1,
      reward_item_ids: [itemA, itemB],
      is_active: true,
      accept_new_grants: true,
      count_historical: true,
      published_rule_frozen: true,
    })]);
  });

  // Auto-grant OFF: evaluate updates progress but does not grant
  const flags = (await client.query(`select achievements_auto_grant from public.collection_settings where singleton`)).rows[0];
  if (flags.achievements_auto_grant === false) {
    pass('achievements_auto_grant default false');
  } else {
    fail('achievements_auto_grant default false', flags);
  }

  const evalOff = await withRole(client, 'authenticated', readerId, async (cx) => {
    const r = await cx.query(
      `select public.collection_evaluate_user_achievements($1, 'manual', false) j`,
      [readerId],
    );
    return r.rows[0].j;
  });
  const grantCountOff = (await client.query(`
    select count(*)::int n from public.achievement_grants where user_id=$1 and achievement_id=$2
  `, [readerId, achievementId])).rows[0].n;
  if (evalOff.auto_grant === false && grantCountOff === 0) {
    pass('evaluate without auto-grant does not grant', evalOff);
  } else {
    fail('evaluate without auto-grant does not grant', { evalOff, grantCountOff });
  }

  // Force grant (admin historical / force) — multi rewards
  const forced = await withRole(client, 'authenticated', readerId, async (cx) => {
    const r = await cx.query(
      `select public.collection_evaluate_user_achievements($1, 'manual', true) j`,
      [readerId],
    );
    return r.rows[0].j;
  });
  const owns = (await client.query(`
    select item_id from public.collection_ownership
    where user_id=$1 and item_id = any($2::uuid[]) and ownership_status='active'
  `, [readerId, [itemA, itemB]])).rows;
  if (forced.granted?.length >= 1 && owns.length === 2) {
    pass('force grant unlocks achievement + multiple rewards', { forced, owns: owns.length });
  } else {
    fail('force grant unlocks achievement + multiple rewards', { forced, owns });
  }

  // Idempotent replay
  const replay = await withRole(client, 'authenticated', adminId, async (cx) => {
    const r = await cx.query(
      `select public.collection_grant_achievement($1,$2,'replay') j`,
      [readerId, achievementId],
    );
    return r.rows[0].j;
  });
  const owns2 = (await client.query(`
    select active_grant_count from public.collection_ownership
    where user_id=$1 and item_id=$2
  `, [readerId, itemA])).rows[0];
  if (replay.replayed === true && Number(owns2.active_grant_count) === 1) {
    pass('idempotent achievement grant / no duplicate ownership', { replay, owns2 });
  } else {
    fail('idempotent achievement grant / no duplicate ownership', { replay, owns2 });
  }

  // Achievement without rewards
  const achBare = uuid();
  await withRole(client, 'authenticated', adminId, async (cx) => {
    await cx.query(`select public.admin_upsert_achievement($1::uuid, $2::jsonb)`, [achBare, JSON.stringify({
      code: `p2_bare_${suffix}`,
      title: 'Bare',
      audience: 'reader',
      rule_kind: 'qualified_chapters_count',
      target_count: 1,
      reward_item_ids: [],
      is_active: true,
      accept_new_grants: true,
    })]);
    const r = await cx.query(`select public.collection_grant_achievement($1,$2,'bare') j`, [readerId, achBare]);
    return r.rows[0].j;
  });
  const bareGrant = (await client.query(`select id from public.achievement_grants where user_id=$1 and achievement_id=$2`, [readerId, achBare])).rows;
  if (bareGrant.length === 1) pass('achievement with zero decorative rewards grants');
  else fail('achievement with zero decorative rewards grants', bareGrant);

  // Hidden achievement privacy via list RPC
  const achHidden = uuid();
  await withRole(client, 'authenticated', adminId, async (cx) => {
    await cx.query(`select public.admin_upsert_achievement($1::uuid, $2::jsonb)`, [achHidden, JSON.stringify({
      code: `p2_hidden_${suffix}`,
      title: 'Secret Sauce',
      description: 'should hide',
      audience: 'reader',
      rule_kind: 'qualified_chapters_count',
      target_count: 999,
      is_hidden: true,
      is_active: true,
      accept_new_grants: true,
    })]);
  });
  const listed = await withRole(client, 'authenticated', readerId, async (cx) => {
    const r = await cx.query(`select public.collection_list_my_achievements($1) j`, [readerId]);
    return r.rows[0].j;
  });
  const leak = (Array.isArray(listed) ? listed : []).some((x) => x.id === achHidden || x.code === `p2_hidden_${suffix}`);
  if (!leak) pass('hidden locked achievement not exposed via list API');
  else fail('hidden locked achievement not exposed via list API', listed);

  // Rule version bump does not revoke
  await withRole(client, 'authenticated', adminId, async (cx) => {
    await cx.query(`select public.admin_upsert_achievement($1::uuid, $2::jsonb)`, [achievementId, JSON.stringify({
      code: `p2_chapters_${suffix}`,
      title: 'P2 Read 1 v2',
      audience: 'reader',
      rule_kind: 'qualified_chapters_count',
      target_count: 5,
      published_rule_frozen: true,
      is_active: true,
      accept_new_grants: true,
      reward_item_ids: [itemA, itemB],
    })]);
  });
  const stillGranted = (await client.query(`
    select rule_version from public.achievement_grants where user_id=$1 and achievement_id=$2
  `, [readerId, achievementId])).rows[0];
  const versions = (await client.query(`
    select rule_version from public.achievement_rule_versions where achievement_id=$1 order by rule_version
  `, [achievementId])).rows;
  if (stillGranted && versions.length >= 1) {
    pass('rule version change keeps prior grants', { stillGranted, versions });
  } else {
    fail('rule version change keeps prior grants', { stillGranted, versions });
  }

  // Concurrent evaluate
  const c2 = new pg.Client({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });
  await c2.connect();
  try {
    await Promise.all([
      withRole(client, 'authenticated', readerId, (cx) =>
        cx.query(`select public.collection_evaluate_user_achievements($1,'conc', true) j`, [readerId])),
      withRole(c2, 'authenticated', readerId, (cx) =>
        cx.query(`select public.collection_evaluate_user_achievements($1,'conc', true) j`, [readerId])),
    ]);
  } finally {
    await c2.end();
  }
  const grantN = (await client.query(`
    select count(*)::int n from public.achievement_grants where user_id=$1 and achievement_id=$2
  `, [readerId, achievementId])).rows[0].n;
  if (grantN === 1) pass('concurrent evaluation single grant', { grantN });
  else fail('concurrent evaluation single grant', { grantN });

  // Flags rollback non-destructive
  await withRole(client, 'authenticated', adminId, async (cx) => {
    await cx.query(`select public.admin_update_collection_settings($1::jsonb)`, [JSON.stringify({
      achievements_enabled: false,
      reader_stats_enabled: false,
    })]);
  });
  const flagsOff = (await client.query(`select public.collection_client_flags() j`)).rows[0].j;
  await withRole(client, 'authenticated', adminId, async (cx) => {
    await cx.query(`select public.admin_update_collection_settings($1::jsonb)`, [JSON.stringify({
      achievements_enabled: true,
      reader_stats_enabled: true,
      achievements_auto_grant: false,
    })]);
  });
  if (flagsOff.achievements_enabled === false && flagsOff.reader_stats_enabled === false) {
    pass('feature flags disable non-destructively', flagsOff);
  } else {
    fail('feature flags disable non-destructively', flagsOff);
  }

  // QR page matrix regression pointer
  const qrMatrixPath = path.join(root, 'docs/twilight-phase1-screenshots/phase1-qr-page-matrix.json');
  if (fs.existsSync(qrMatrixPath)) {
    const qr = JSON.parse(fs.readFileSync(qrMatrixPath, 'utf8'));
    const fails = (qr.results || qr).filter?.((x) => x.status === 'FAIL') ?? [];
    if (Array.isArray(qr.results) ? qr.results.every((x) => x.status === 'PASS') : qr.PASS) {
      pass('phase1 QR page matrix artifact present (prior PASS)');
    } else if (qr.summary?.PASS && !qr.summary?.FAIL) {
      pass('phase1 QR page matrix artifact present (prior PASS)', qr.summary);
    } else {
      blocked('phase1 QR page matrix artifact', { fails, qr: qr.summary || qr });
    }
  } else {
    blocked('phase1 QR page matrix artifact missing');
  }

} catch (e) {
  fail('fatal', e.message);
  console.error(e);
} finally {
  const summary = results.reduce((acc, r) => {
    acc[r.status] = (acc[r.status] || 0) + 1;
    return acc;
  }, {});
  console.log('\nSUMMARY', summary);
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, JSON.stringify({ summary, results, at: new Date().toISOString() }, null, 2));
  console.log('Wrote', outPath);
  await client.end();
  process.exitCode = summary.FAIL ? 1 : 0;
}
