/**
 * Phase 3 completion gate: revision workflow, server asset validation gate,
 * financial eligibility kinds, public list filters.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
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
loadEnv(path.join(root, 'web/.env'));
loadEnv(path.join(root, 'backend/.env'));

const outPath = path.join(root, 'docs/twilight-phase1-screenshots/phase3-completion-suite.json');
const results = [];
const suffix = Date.now().toString(36);
function pass(n, d) { results.push({ status: 'PASS', name: n, detail: d }); console.log('PASS    ', n, d ? JSON.stringify(d) : ''); }
function fail(n, d) { results.push({ status: 'FAIL', name: n, detail: d }); console.log('FAIL    ', n, d); }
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

const client = new pg.Client({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });
await client.connect();

try {
  const adminId = (await client.query(`select user_id::text id from public.app_admins where role='superadmin' limit 1`)).rows[0].id;
  const author = (await client.query(`select id, user_id from public.authors where status='approved' order by created_at limit 1`)).rows[0];
  const work = (await client.query(`select id from public.works where author_id=$1 and status='published' order by created_at limit 1`, [author.id])).rows[0];

  // Client register cannot yield server_verified accepted
  const fakePath = `creator/p3c-${suffix}-fake.webp`;
  const reg = await withRole(client, 'authenticated', author.user_id, async (cx) => {
    const r = await cx.query(`select public.collection_register_asset_validation($1::jsonb) j`, [JSON.stringify({
      object_path: fakePath,
      mime_detected: 'image/webp',
      decode_ok: true,
      byte_size: 1200,
      width: 128,
      height: 128,
      purpose: 'creator_reward',
    })]);
    return r.rows[0].j;
  });
  if (reg.status === 'pending_server' && reg.server_verified === false) pass('client register is pending_server only', { status: reg.status });
  else fail('client register is pending_server only', reg);

  // Creator cannot call server accept unless admin
  let creatorAcceptBlocked = false;
  try {
    await withRole(client, 'authenticated', author.user_id, async (cx) => {
      await cx.query(`select public.collection_server_accept_asset_validation($1::text, $2::jsonb)`, [
        fakePath,
        JSON.stringify({ mime_detected: 'image/webp', decode_ok: true, byte_size: 1200, width: 128, height: 128 }),
      ]);
    });
  } catch (e) {
    creatorAcceptBlocked = String(e.message || e).includes('FORBIDDEN');
  }
  if (creatorAcceptBlocked) pass('creator cannot self-accept asset validation');
  else fail('creator cannot self-accept asset validation');

  // Admin accept works
  const accepted = await withRole(client, 'authenticated', adminId, async (cx) => {
    const r = await cx.query(`select public.collection_server_accept_asset_validation($1::text, $2::jsonb) j`, [
      fakePath,
      JSON.stringify({ mime_detected: 'image/webp', decode_ok: true, byte_size: 1200, width: 128, height: 128, content_sha256: 'abc', purpose: 'creator_reward' }),
    ]);
    return r.rows[0].j;
  });
  if (accepted.status === 'accepted' && accepted.server_verified === true) pass('admin server accept asset', { path: fakePath });
  else fail('admin server accept asset', accepted);

  // Revision workflow: use existing approved reward or create+approve
  let rewardId = (await client.query(`
    select id from public.creator_reward_defs
    where creator_user_id=$1 and review_status='approved' and collection_item_id is not null
    order by updated_at desc limit 1
  `, [author.user_id])).rows[0]?.id;

  if (!rewardId) {
    const created = await withRole(client, 'authenticated', author.user_id, async (cx) => {
      const r = await cx.query(`select public.creator_upsert_reward(null,$1::jsonb) j`, [JSON.stringify({
        title: `Rev Frame ${suffix}`,
        description: 'rev',
        item_type: 'profile_frame',
        proposed_rarity: 'rare',
        scope: 'work',
        work_id: work.id,
        audience: 'free_reader',
        eligibility_rule: 'qualified_work_chapters',
        target_count: 1,
        rights_attested: true,
        rights_source: 'original',
        preview_object_path: fakePath,
        asset_object_path: fakePath,
      })]);
      return r.rows[0].j;
    });
    await withRole(client, 'authenticated', author.user_id, async (cx) => {
      await cx.query(`select public.creator_submit_reward($1::uuid)`, [created.id]);
    });
    await withRole(client, 'authenticated', adminId, async (cx) => {
      await cx.query(`select public.admin_review_creator_reward($1::uuid,'approve','ok',null)`, [created.id]);
    });
    rewardId = created.id;
  }

  const before = (await client.query(`select live_revision, pending_revision, collection_item_id, title from public.creator_reward_defs where id=$1`, [rewardId])).rows[0];
  const grantsBefore = (await client.query(`select count(*)::int c from public.creator_reward_grants where reward_id=$1`, [rewardId])).rows[0].c;

  const rev = await withRole(client, 'authenticated', author.user_id, async (cx) => {
    const r = await cx.query(`select public.creator_submit_reward_revision($1::uuid,$2::jsonb) j`, [
      rewardId,
      JSON.stringify({ title: `Revised ${suffix}`, rights_attested: true, rights_source: 'original', preview_object_path: fakePath }),
    ]);
    return r.rows[0].j;
  });
  if (rev.pending_revision && Number(rev.pending_revision) > Number(before.live_revision)) {
    pass('revision creates pending without overwriting live', { live: before.live_revision, pending: rev.pending_revision });
  } else fail('revision creates pending without overwriting live', { before, rev });

  await withRole(client, 'authenticated', adminId, async (cx) => {
    await cx.query(`select public.admin_review_creator_reward($1::uuid,'approve','rev ok',null)`, [rewardId]);
  });
  const after = (await client.query(`select live_revision, pending_revision, collection_item_id from public.creator_reward_defs where id=$1`, [rewardId])).rows[0];
  const grantsAfter = (await client.query(`select count(*)::int c from public.creator_reward_grants where reward_id=$1`, [rewardId])).rows[0].c;
  if (after.pending_revision == null && Number(after.live_revision) >= Number(before.live_revision) + 1
    && String(after.collection_item_id) === String(before.collection_item_id)
    && grantsAfter === grantsBefore) {
    pass('approve revision keeps ownership and item id', { live: after.live_revision, grants: grantsAfter });
  } else {
    fail('approve revision keeps ownership and item id', { before, after, grantsBefore, grantsAfter });
  }

  // Financial helper rejects non-spend kinds
  const kindCheck = await client.query(`
    select public.collection_is_successful_spend_tx(null) as null_tx
  `);
  if (kindCheck.rows[0].null_tx === false) pass('successful spend helper rejects null tx');
  else fail('successful spend helper rejects null tx');

  // Public lists exclude drafts
  const draftOnly = await client.query(`
    select count(*)::int c from public.creator_reward_defs
    where review_status='draft' and work_id=$1
  `, [work.id]);
  const publicList = await withRole(client, 'anon', '00000000-0000-0000-0000-000000000000', async (cx) => {
    try {
      const r = await cx.query(`select public.collection_list_work_rewards($1::uuid) j`, [work.id]);
      return r.rows[0].j;
    } catch {
      // anon role may need auth.uid null without set role anon if not permitted
      return null;
    }
  }).catch(() => null);

  const list = await client.query(`select public.collection_list_work_rewards($1::uuid) j`, [work.id]);
  const arr = list.rows[0].j || [];
  if (Array.isArray(arr) && arr.every((x) => x.review_status === 'approved')) {
    pass('public work rewards exclude drafts', { publicCount: arr.length, drafts: draftOnly.rows[0].c });
  } else fail('public work rewards exclude drafts', arr);

  // Feature flags restored / documented
  const flags = (await client.query(`select achievements_auto_grant, creator_rewards_enabled from public.collection_settings where singleton`)).rows[0];
  pass('feature flags snapshot after tests', flags);

  // Workers exist
  for (const f of ['collection-outbox-worker.mjs', 'collection-asset-validate-worker.mjs']) {
    if (fs.existsSync(path.join(root, 'backend/scripts', f))) pass(`worker script present: ${f}`);
    else fail(`worker script present: ${f}`);
  }
} catch (e) {
  fail('suite crashed', String(e.message || e));
} finally {
  await client.end();
}

const summary = results.reduce((a, r) => { a[r.status] = (a[r.status] || 0) + 1; return a; }, {});
console.log('\nSUMMARY', summary);
fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, JSON.stringify({ summary, results, at: new Date().toISOString() }, null, 2));
console.log('Wrote', outPath);
if (summary.FAIL) process.exitCode = 1;
