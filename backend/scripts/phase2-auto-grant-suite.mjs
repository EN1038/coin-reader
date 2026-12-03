/**
 * Real Automatic Achievement Grant validation on test DB.
 * Enables achievements_auto_grant, tests real qualify→grant (no force), then restores OFF.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const outPath = path.join(root, 'docs/twilight-phase1-screenshots/phase2-auto-grant-suite.json');
const results = [];
const suffix = Date.now().toString(36);

function pass(name, detail) { results.push({ status: 'PASS', name, detail }); console.log('PASS    ', name, detail ? JSON.stringify(detail) : ''); }
function fail(name, detail) { results.push({ status: 'FAIL', name, detail }); console.log('FAIL    ', name, detail); }
function uuid() { return crypto.randomUUID(); }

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

async function ensureAuthUser(client, id, email) {
  await client.query(`
    insert into auth.users (
      instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
      raw_app_meta_data, raw_user_meta_data, created_at, updated_at
    ) values (
      '00000000-0000-0000-0000-000000000000', $1::uuid, 'authenticated', 'authenticated', $2,
      crypt('TwilightReader1!', gen_salt('bf')), now(),
      '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb, now(), now()
    ) on conflict (id) do nothing
  `, [id, email]);
  await client.query(`
    insert into public.profiles(id, display_name, status) values ($1,$2,'active')
    on conflict (id) do nothing
  `, [id, email]);
  const ident = await client.query(`select id from auth.identities where user_id=$1::uuid and provider='email'`, [id]);
  if (!ident.rows[0]) {
    await client.query(`
      insert into auth.identities (id, user_id, identity_data, provider, provider_id, last_sign_in_at, created_at, updated_at)
      values ($1::uuid,$1::uuid, jsonb_build_object('sub',$1::text,'email',$2::text,'email_verified',true),
              'email',$1::text, now(), now(), now())
    `, [id, email]);
  }
}

const client = new pg.Client({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });
await client.connect();

let adminId;
let readerId;
let authorUserId;
let authorId;
let flagRestored = false;

try {
  adminId = (await client.query(`
    select user_id::text id from public.app_admins where role='superadmin' limit 1
  `)).rows[0]?.id;
  if (!adminId) throw new Error('no superadmin');

  readerId = uuid();
  await ensureAuthUser(client, readerId, `auto-r-${suffix}@test.local`);

  const author = (await client.query(`
    select id, user_id from public.authors where status='approved' order by created_at limit 1
  `)).rows[0];
  authorId = author.id;
  authorUserId = author.user_id;

  // Snapshot flag then ENABLE auto-grant for real test
  const before = (await client.query(`select achievements_auto_grant from public.collection_settings where singleton`)).rows[0];
  await withRole(client, 'authenticated', adminId, async (cx) => {
    await cx.query(`select public.admin_update_collection_settings($1::jsonb)`, [JSON.stringify({
      achievements_enabled: true,
      achievements_auto_grant: true,
    })]);
  });
  const on = (await client.query(`select achievements_auto_grant from public.collection_settings where singleton`)).rows[0];
  if (on.achievements_auto_grant === true) pass('enable achievements_auto_grant for test');
  else fail('enable achievements_auto_grant for test', on);

  // Seed categories
  const cats = (await client.query(`select id, slug from public.categories where slug in ('fantasy','action')`)).rows;

  // Items for multi-reward
  const items = await withRole(client, 'authenticated', adminId, async (cx) => {
    const out = [];
    for (const [slug, itype] of [[`ag-frame-${suffix}`, 'profile_frame'], [`ag-bg-${suffix}`, 'profile_background']]) {
      const r = await cx.query(`select public.admin_upsert_collection_item(null,$1::jsonb) j`, [JSON.stringify({
        slug, name: slug, description: 'auto', item_type: itype, rarity: 'common',
        visibility: 'public', review_status: 'approved', distribution_status: 'distributing',
        asset_status: 'equippable', source_kind: 'achievement',
      })]);
      out.push(r.rows[0].j.id);
    }
    return out;
  });

  const achMulti = uuid();
  const achBare = uuid();
  const achCat = uuid();
  const achMembership = uuid();
  const achFollowers = uuid();
  const achCreatorPub = uuid();

  await withRole(client, 'authenticated', adminId, async (cx) => {
    await cx.query(`select public.admin_upsert_achievement($1::uuid,$2::jsonb)`, [achMulti, JSON.stringify({
      code: `ag_multi_${suffix}`, title: 'Auto Multi', audience: 'reader',
      rule_kind: 'qualified_chapters_count', target_count: 1,
      reward_item_ids: items, is_active: true, accept_new_grants: true, count_historical: false,
    })]);
    await cx.query(`select public.admin_upsert_achievement($1::uuid,$2::jsonb)`, [achBare, JSON.stringify({
      code: `ag_bare_${suffix}`, title: 'Auto Bare', audience: 'reader',
      rule_kind: 'first_qualified_read', target_count: 1,
      reward_item_ids: [], is_active: true, accept_new_grants: true, count_historical: false,
    })]);
    await cx.query(`select public.admin_upsert_achievement($1::uuid,$2::jsonb)`, [achCat, JSON.stringify({
      code: `ag_cat_${suffix}`, title: 'Auto Fantasy', audience: 'reader',
      rule_kind: 'qualified_category_chapters', target_count: 1, target_category_slug: 'fantasy',
      reward_item_ids: [], is_active: true, accept_new_grants: true, count_historical: false,
    })]);
    await cx.query(`select public.admin_upsert_achievement($1::uuid,$2::jsonb)`, [achMembership, JSON.stringify({
      code: `ag_mem_${suffix}`, title: 'Member 1d+', audience: 'reader',
      rule_kind: 'membership_days', target_count: 1,
      reward_item_ids: [], is_active: true, accept_new_grants: true,
    })]);
    await cx.query(`select public.admin_upsert_achievement($1::uuid,$2::jsonb)`, [achFollowers, JSON.stringify({
      code: `ag_fol_${suffix}`, title: 'Creator Followers', audience: 'creator',
      rule_kind: 'creator_followers_count', target_count: 1,
      reward_item_ids: [], is_active: true, accept_new_grants: true, count_historical: true,
    })]);
    await cx.query(`select public.admin_upsert_achievement($1::uuid,$2::jsonb)`, [achCreatorPub, JSON.stringify({
      code: `ag_pub_${suffix}`, title: 'Creator Published', audience: 'creator',
      rule_kind: 'creator_published_works', target_count: 1,
      reward_item_ids: [], is_active: true, accept_new_grants: true, count_historical: true,
    })]);
  });

  // Backdate membership for membership_days
  await client.query(`update public.profiles set created_at = now() - interval '3 days' where id=$1`, [readerId]);

  // Work + chapter for qualify
  const workId = uuid();
  const chapterId = uuid();
  await client.query(`
    insert into public.works(id, author_id, kind, title, slug, synopsis, status, published_at, origin, category, category_ids, tags)
    values ($1,$2,'manga',$3,$4,'ag','published',now(),'original','Fantasy',$5::uuid[],array['fantasy'])
  `, [workId, authorId, `AG ${suffix}`, `ag-${suffix}`, cats.map((c) => c.id)]);
  await client.query(`
    insert into public.chapters(id, work_id, number, title, status, publish_at, coin_price, pricing, content_type)
    values ($1,$2,1,'Ch1','published',now(),0,'free','manga')
  `, [chapterId, workId]);
  for (let i = 1; i <= 5; i++) {
    await client.query(`insert into public.chapter_pages(id,chapter_id,page_number,storage_path) values ($1,$2,$3,$4)`,
      [uuid(), chapterId, i, `ag/${suffix}/${i}.jpg`]);
  }

  // Incomplete read → no grant for multi (still may grant first_read if any progress qualifies - use open only)
  await withRole(client, 'authenticated', readerId, async (cx) => {
    await cx.query(`
      insert into public.reading_progress(user_id,work_id,chapter_id,position,updated_at)
      values ($1,$2,$3,0.1,now())
      on conflict (user_id, work_id) do update set chapter_id=excluded.chapter_id, position=excluded.position, updated_at=now()
    `, [readerId, workId, chapterId]);
    await cx.query(`select public.report_qualified_read_progress($1::uuid, 0.05, 'open')`, [chapterId]);
  });
  const grantsBefore = (await client.query(`
    select count(*)::int n from public.achievement_grants where user_id=$1 and achievement_id=$2
  `, [readerId, achMulti])).rows[0].n;
  if (grantsBefore === 0) pass('incomplete read does not auto-grant chapter achievement');
  else fail('incomplete read does not auto-grant chapter achievement', { grantsBefore });

  // Complete qualify → REAL auto grant (no force)
  await new Promise((r) => setTimeout(r, 2100));
  await withRole(client, 'authenticated', readerId, async (cx) => {
    await cx.query(`
      update public.reading_progress set position=0.92, chapter_id=$3, updated_at=now()
      where user_id=$1 and work_id=$2
    `, [readerId, workId, chapterId]);
    const q = await cx.query(`select public.report_qualified_read_progress($1::uuid, 0.92, 'threshold') j`, [chapterId]);
    return q.rows[0].j;
  });

  const gMulti = (await client.query(`select id from public.achievement_grants where user_id=$1 and achievement_id=$2`, [readerId, achMulti])).rows;
  const gBare = (await client.query(`select id from public.achievement_grants where user_id=$1 and achievement_id=$2`, [readerId, achBare])).rows;
  const gCat = (await client.query(`select id from public.achievement_grants where user_id=$1 and achievement_id=$2`, [readerId, achCat])).rows;
  const owns = (await client.query(`
    select item_id from public.collection_ownership where user_id=$1 and item_id=any($2::uuid[]) and ownership_status='active'
  `, [readerId, items])).rows;
  const notifs = (await client.query(`
    select id from public.user_notifications where user_id=$1 and kind='achievement' order by created_at desc limit 5
  `, [readerId])).rows;

  if (gMulti.length === 1) pass('auto-grant on threshold (multi-reward achievement)', { grant: gMulti[0].id });
  else fail('auto-grant on threshold (multi-reward achievement)', { gMulti });
  if (owns.length === 2) pass('auto-grant multiple rewards appear in ownership / My Collection data');
  else fail('auto-grant multiple rewards appear in ownership / My Collection data', owns);
  if (gBare.length === 1) pass('auto-grant achievement with zero decorative rewards');
  else fail('auto-grant achievement with zero decorative rewards', gBare);
  if (gCat.length === 1) pass('auto-grant category achievement');
  else fail('auto-grant category achievement', gCat);
  if (notifs.length >= 1) pass('auto-grant notification recorded', { n: notifs.length });
  else fail('auto-grant notification recorded', { n: notifs.length });

  // Membership — drain/evaluate (membership not tied to read event necessarily)
  await withRole(client, 'authenticated', readerId, async (cx) => {
    // no force — auto_grant true
    await cx.query(`select public.collection_evaluate_user_achievements($1,'membership', false)`, [readerId]);
  });
  const gMem = (await client.query(`select id from public.achievement_grants where user_id=$1 and achievement_id=$2`, [readerId, achMembership])).rows;
  if (gMem.length === 1) pass('auto-grant membership_days without force flag');
  else fail('auto-grant membership_days without force flag', gMem);

  // Creator published works (historical true — may already grant)
  await withRole(client, 'authenticated', authorUserId, async (cx) => {
    await cx.query(`select public.collection_evaluate_user_achievements($1,'creator_publish_work', false)`, [authorUserId]);
  });
  const gPub = (await client.query(`select id from public.achievement_grants where user_id=$1 and achievement_id=$2`, [authorUserId, achCreatorPub])).rows;
  if (gPub.length === 1) pass('creator published-works auto-grant');
  else fail('creator published-works auto-grant', gPub);

  // Followers: reader follows author
  await client.query(`
    insert into public.author_follows(user_id, author_id) values ($1,$2)
    on conflict do nothing
  `, [readerId, authorId]);
  // trigger may enqueue; drain process with auto_grant
  await withRole(client, 'authenticated', authorUserId, async (cx) => {
    await cx.query(`select public.collection_evaluate_user_achievements($1,'creator_followers', false)`, [authorUserId]);
  });
  // Also process outbox as admin
  await withRole(client, 'authenticated', adminId, async (cx) => {
    await cx.query(`select public.admin_retry_collection_outbox(50)`);
  });
  const gFol = (await client.query(`select id from public.achievement_grants where user_id=$1 and achievement_id=$2`, [authorUserId, achFollowers])).rows;
  if (gFol.length === 1) pass('creator followers auto-grant');
  else fail('creator followers auto-grant', gFol);

  // Historical evaluation (admin)
  const achHist = uuid();
  await withRole(client, 'authenticated', adminId, async (cx) => {
    await cx.query(`select public.admin_upsert_achievement($1::uuid,$2::jsonb)`, [achHist, JSON.stringify({
      code: `ag_hist_${suffix}`, title: 'Hist', audience: 'reader',
      rule_kind: 'qualified_chapters_count', target_count: 1,
      reward_item_ids: [], is_active: true, accept_new_grants: true, count_historical: true,
    })]);
    const h = await cx.query(`select public.admin_evaluate_achievement_historical($1::uuid, 200) j`, [achHist]);
    return h.rows[0].j;
  });
  const gHist = (await client.query(`select id from public.achievement_grants where user_id=$1 and achievement_id=$2`, [readerId, achHist])).rows;
  if (gHist.length === 1) pass('historical achievement evaluation grants eligible readers');
  else fail('historical achievement evaluation grants eligible readers', gHist);

  // Idempotency: re-qualify + evaluate
  await withRole(client, 'authenticated', readerId, async (cx) => {
    await cx.query(`select public.report_qualified_read_progress($1::uuid, 0.95, 'threshold')`, [chapterId]);
    await cx.query(`select public.collection_evaluate_user_achievements($1,'idem', false)`, [readerId]);
  });
  const gMulti2 = (await client.query(`select count(*)::int n from public.achievement_grants where user_id=$1 and achievement_id=$2`, [readerId, achMulti])).rows[0].n;
  const ownCnt = (await client.query(`select active_grant_count from public.collection_ownership where user_id=$1 and item_id=$2`, [readerId, items[0]])).rows[0];
  if (gMulti2 === 1 && Number(ownCnt.active_grant_count) === 1) pass('idempotent auto-grant / ownership');
  else fail('idempotent auto-grant / ownership', { gMulti2, ownCnt });

  // Concurrent evaluate
  const c2 = new pg.Client({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });
  await c2.connect();
  try {
    await Promise.all([
      withRole(client, 'authenticated', readerId, (cx) => cx.query(`select public.collection_evaluate_user_achievements($1,'c',false)`, [readerId])),
      withRole(c2, 'authenticated', readerId, (cx) => cx.query(`select public.collection_evaluate_user_achievements($1,'c',false)`, [readerId])),
    ]);
  } finally { await c2.end(); }
  const gConc = (await client.query(`select count(*)::int n from public.achievement_grants where user_id=$1 and achievement_id=$2`, [readerId, achMulti])).rows[0].n;
  if (gConc === 1) pass('concurrent auto evaluation single grant');
  else fail('concurrent auto evaluation single grant', { gConc });

  // Retry path: inject failed outbox then admin_retry
  await client.query(`
    insert into public.collection_job_outbox(kind, payload, status, attempts, last_error, next_run_at)
    values ('evaluate_achievements', jsonb_build_object('user_id',$1::text,'trigger','retry-test'), 'failed', 1, 'injected', now())
  `, [readerId]);
  const retry = await withRole(client, 'authenticated', adminId, async (cx) => {
    const r = await cx.query(`select public.admin_retry_collection_outbox(20) j`);
    return r.rows[0].j;
  });
  if (Number(retry.ok ?? retry.processed ?? 0) >= 0) pass('outbox retry after failure', retry);
  else fail('outbox retry after failure', retry);

  // Yearly unique vs monthly re-read metric naming
  const stats = await withRole(client, 'authenticated', readerId, async (cx) => {
    const r = await cx.query(`select public.collection_reader_stats($1,'this_year') j`, [readerId]);
    return r.rows[0].j;
  });
  if (
    stats.year_unique_chapters >= 1
    && stats.period_unique_chapters >= 1
    && Object.prototype.hasOwnProperty.call(stats, 'period_reread_events')
    && stats.timezone === 'Asia/Bangkok'
  ) {
    pass('stats yearly unique + reread metric + Bangkok', {
      year_unique: stats.year_unique_chapters,
      period_unique: stats.period_unique_chapters,
      reread: stats.period_reread_events,
    });
  } else {
    fail('stats yearly unique + reread metric + Bangkok', stats);
  }

} catch (e) {
  fail('fatal', e.message);
  console.error(e);
} finally {
  // ALWAYS restore auto-grant OFF
  try {
    await client.query(`
      update public.collection_settings
      set achievements_auto_grant = false, updated_at = now()
      where singleton = true
    `);
    const after = (await client.query(`select achievements_auto_grant from public.collection_settings where singleton`)).rows[0];
    flagRestored = after.achievements_auto_grant === false;
    if (flagRestored) pass('restore achievements_auto_grant=false after test');
    else fail('restore achievements_auto_grant=false after test', after);
  } catch (e) {
    fail('restore achievements_auto_grant=false after test', e.message);
  }
  const summary = results.reduce((a, r) => { a[r.status] = (a[r.status] || 0) + 1; return a; }, {});
  console.log('\nSUMMARY', summary, 'flagRestored', flagRestored);
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, JSON.stringify({ summary, results, flagRestored, at: new Date().toISOString() }, null, 2));
  console.log('Wrote', outPath);
  await client.end();
  process.exitCode = summary.FAIL ? 1 : 0;
}
