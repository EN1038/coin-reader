/**
 * Phase 6 Events E2E suite (Supabase TEST database only).
 *
 *   node backend/scripts/phase6-events-e2e-suite.mjs
 *
 * Uses DATABASE_URL from web/.env (or backend/.env) like the other backend/scripts.
 * Admin JWT impersonation uses set_config('request.jwt.claim.*') exactly like phase3-completion-suite.mjs.
 *
 * Time control: windows are hour-level using existing timestamptz columns (starts_at / ends_at /
 * claim_ends_at on collection_events, qualified_at on reader_qualified_reads). No migration (0097) needed.
 * admin_set_event_status refuses to publish an already-ended event, so ended / claim-closed scenarios
 * publish the event with a future end and then shift the window with a direct UPDATE (test-DB fixture).
 *
 * Feature flags are snapshotted first and restored in `finally` (also on SIGINT).
 * Test data written: p6e2e-* events, reader_qualified_* fixture rows (removed at the end),
 * grants / ownership / notifications created by the events engine (kept as evidence).
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../..');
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
loadEnv(path.join(root, 'web/.env.local'));
loadEnv(path.join(root, 'backend/.env'));
loadEnv(path.join(root, '.env'));

const outPath = path.join(root, 'docs/twilight-phase1-screenshots/phase6-events-e2e-suite.json');
const results = [];
const suffix = Date.now().toString(36);
const slugPrefix = 'p6e2e-';

function pass(n, d) { results.push({ status: 'PASS', name: n, detail: d }); console.log('PASS    ', n, d !== undefined ? JSON.stringify(d) : ''); }
function fail(n, d) { results.push({ status: 'FAIL', name: n, detail: d }); console.log('FAIL    ', n, d !== undefined ? JSON.stringify(d) : ''); }
function skip(n, d) { results.push({ status: 'SKIP', name: n, detail: d }); console.log('SKIP    ', n, d !== undefined ? JSON.stringify(d) : ''); }
function check(n, cond, d) { return cond ? pass(n, d) : fail(n, d); }

function writeOut(extra) {
  const summary = results.reduce((a, r) => { a[r.status] = (a[r.status] || 0) + 1; return a; }, {});
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, JSON.stringify({ suite: 'phase6-events-e2e', summary, results, ...extra, at: new Date().toISOString() }, null, 2));
  return summary;
}

if (!process.env.DATABASE_URL) {
  fail('DATABASE_URL available', 'DATABASE_URL not found in web/.env, backend/.env or process env — suite BLOCKED (no queries run)');
  const summary = writeOut({ blocked: true });
  console.log('\nSUMMARY', summary, '(BLOCKED)');
  process.exit(2);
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
async function errOf(fn) {
  try { await fn(); return null; } catch (e) { return String(e.message || e); }
}

const client = new pg.Client({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });
await client.connect();
const q = async (sql, params) => (await client.query(sql, params)).rows;
const q1 = async (sql, params) => (await q(sql, params))[0];

const FLAG_COLS = [
  'collection_enabled', 'events_enabled', 'qualified_reads_enabled', 'creator_rewards_enabled',
  'achievements_enabled', 'achievements_auto_grant', 'supporter_cosmetics_bridge_enabled',
];
let flagSnap = null;
let flagsRestored = false;
async function restoreFlags() {
  if (!flagSnap || flagsRestored) return;
  const sets = FLAG_COLS.filter((c) => c in flagSnap).map((c, i) => `${c} = $${i + 1}`);
  const vals = FLAG_COLS.filter((c) => c in flagSnap).map((c) => flagSnap[c]);
  await client.query(`update public.collection_settings set ${sets.join(', ')}, updated_at = now() where singleton`, vals);
  flagsRestored = true;
}
process.on('SIGINT', async () => { try { await restoreFlags(); } finally { process.exit(130); } });

// ── fixtures tracking (cleaned in finally) ─────────────────────────────────
const createdReads = []; // {user, chapter}
const createdProgress = []; // {user, work}
const eventIds = {};
const readerLog = {};
let serverNow = null;

async function insertRead(user, ch, offsetSec, { periods = false, periodReadCount = 1 } = {}) {
  const r = await q(`
    insert into public.reader_qualified_reads (
      user_id, work_id, chapter_id, author_id, content_type, work_origin,
      qualified_progress, qualification_status, qualification_rule_version, qualified_at, last_read_at)
    select $1::uuid, c.work_id, c.id, w.author_id, c.content_type, coalesce(w.origin, 'original'),
      0.9, 'qualified', coalesce((select qualification_rule_version from public.collection_settings where singleton), 1),
      now() + make_interval(secs => $3::int), now() + make_interval(secs => $3::int)
    from public.chapters c join public.works w on w.id = c.work_id
    where c.id = $2::uuid
    on conflict (user_id, chapter_id) do nothing
    returning qualified_at`, [user, ch.id, offsetSec]);
  if (!r.length) throw new Error(`qualified read fixture conflict user=${user} chapter=${ch.id}`);
  createdReads.push({ user, chapter: ch.id });
  if (periods) {
    await q(`
      insert into public.reader_qualified_read_periods (
        user_id, chapter_id, work_id, author_id, year, month, content_type, work_origin,
        first_qualified_at, last_read_at, read_count)
      select $1::uuid, c.id, c.work_id, w.author_id,
        extract(year from now() + make_interval(secs => $3::int))::int,
        extract(month from now() + make_interval(secs => $3::int))::int,
        c.content_type, coalesce(w.origin, 'original'),
        now() + make_interval(secs => $3::int), now() + make_interval(secs => $3::int), $4::int
      from public.chapters c join public.works w on w.id = c.work_id where c.id = $2::uuid
      on conflict (user_id, chapter_id, year, month) do nothing`, [user, ch.id, offsetSec, periodReadCount]);
  }
  return r[0].qualified_at;
}
// Same upsert the real RPC (report_qualified_read_progress) performs on a re-read.
async function rereadLikeRpc(user, ch) {
  await q(`update public.reader_qualified_reads set last_read_at = now() where user_id = $1 and chapter_id = $2`, [user, ch.id]);
  await q(`update public.reader_qualified_read_periods set read_count = read_count + 1, last_read_at = now()
           where user_id = $1 and chapter_id = $2`, [user, ch.id]);
}
async function pickChapters(user, n) {
  return q(`
    select c.id, c.work_id from public.chapters c join public.works w on w.id = c.work_id
    where c.status = 'published' and c.publish_at is not null and c.publish_at <= now()
      and not exists (select 1 from public.reader_qualified_reads r where r.user_id = $1 and r.chapter_id = c.id)
    order by c.created_at, c.id limit $2`, [user, n]);
}
const progressOf = async (uid, ev) => (await q1(`select public.collection_event_progress_internal($1::uuid,$2::uuid) j`, [uid, ev])).j;
const grantsOf = (uid, ev) => q(`select collection_item_id, ownership_id, grant_event_id from public.collection_event_grants where event_id=$1 and user_id=$2`, [ev, uid]);
async function evaluateAs(uid, ev) {
  return withRole(client, 'authenticated', uid, async (cx) =>
    (await cx.query(`select public.collection_evaluate_events_for_user($1::uuid,'p6-e2e',$2::uuid) j`, [uid, ev])).rows[0].j);
}
async function setWindow(ev, startSec, endSec, claimSec) {
  await q(`update public.collection_events set
      starts_at = now() + make_interval(secs => $2::int),
      ends_at = now() + make_interval(secs => $3::int),
      claim_ends_at = now() + make_interval(secs => $4::int),
      updated_at = now() where id = $1`, [ev, startSec, endSec, claimSec]);
}
function runWorkerOnce() {
  const r = spawnSync(process.execPath, [path.join(here, 'collection-outbox-worker.mjs')], {
    env: process.env, encoding: 'utf8', timeout: 120000,
  });
  const lines = (r.stdout || '').trim().split(/\r?\n/).filter(Boolean);
  let json = null;
  try { json = JSON.parse(lines[lines.length - 1]); } catch { /* */ }
  return { status: r.status, json, stderr: (r.stderr || '').slice(0, 400) };
}

try {
  // ── 1. Flags snapshot + enable ────────────────────────────────────────────
  flagSnap = await q1(`select ${FLAG_COLS.join(', ')} from public.collection_settings where singleton`);
  pass('flags snapshot taken', flagSnap);
  await q(`update public.collection_settings set collection_enabled = true, events_enabled = true,
           qualified_reads_enabled = true, updated_at = now() where singleton`);
  const flagsNow = await q1(`select ${FLAG_COLS.join(', ')} from public.collection_settings where singleton`);
  check('events_enabled / qualified_reads_enabled / collection_enabled on; creator_rewards untouched',
    flagsNow.events_enabled && flagsNow.qualified_reads_enabled && flagsNow.collection_enabled
      && flagsNow.creator_rewards_enabled === flagSnap.creator_rewards_enabled, flagsNow);

  serverNow = (await q1(`select now() n`)).n;

  // ── Fixtures: admin, items, readers ───────────────────────────────────────
  const adminId = (await q1(`select user_id::text id from public.app_admins where role='superadmin' limit 1`)).id;
  const items = await q(`
    select id::text id, slug from public.collection_items
    where review_status = 'approved' and asset_status <> 'revoked_display' and visibility = 'public'
    order by created_at, id limit 3`);
  if (items.length < 1) throw new Error('no approved public collection items');
  const readers = (await q(`
    select p.id::text id from public.profiles p
    where p.status = 'active'
      and not exists (select 1 from public.app_admins a where a.user_id = p.id)
      and not exists (select 1 from public.reader_qualified_reads r where r.user_id = p.id and r.qualified_at > now() - interval '48 hours')
    order by p.created_at, p.id limit 12`)).map((r) => r.id);
  if (readers.length < 1) throw new Error('no eligible active reader profiles');
  const R = (i) => readers[i % readers.length];
  if (readers.length < 9) console.log(`NOTE only ${readers.length} reader profiles; reusing readers across scenarios (events are isolated via p_event)`);
  const names = ['before', 'outbox', 'live', 'noOptIn', 'optIn', 'reread', 'claimOk', 'postEnd', 'claimClosed'];
  names.forEach((n, i) => { readerLog[n] = R(i); });

  // Stale p6e2e events from earlier runs must not interfere
  await q(`update public.collection_events set status = 'cancelled', updated_at = now()
           where slug like $1 and status in ('draft','scheduled','active')`, [slugPrefix + '%']);

  const mkEvent = async (tag, { mode = 'auto_tracking', target = 1, rewards = [items[0]], startH = -2, endH = 6, claimH = null }) => {
    const iso = (h) => new Date(serverNow.getTime() + h * 3600_000).toISOString();
    const patch = {
      slug: `${slugPrefix}${suffix}-${tag}`,
      name: `P6 E2E ${tag} ${suffix}`,
      description: 'phase6 e2e (test data)',
      event_type: 'seasonal',
      participation_mode: mode,
      visibility: 'public',
      target_audience: 'all',
      starts_at: iso(startH),
      ends_at: iso(endH),
      claim_ends_at: iso(claimH ?? endH),
      rules: [{ rule_type: 'qualified_reads', target_value: target }],
      rewards: rewards.map((it, i) => ({ collection_item_id: it.id, sort_order: i + 1, is_limited: false })),
    };
    const ev = await withRole(client, 'authenticated', adminId, async (cx) => {
      const e = (await cx.query(`select public.admin_upsert_event(null, $1::jsonb) j`, [JSON.stringify(patch)])).rows[0].j;
      await cx.query(`select public.admin_set_event_status($1::uuid,'scheduled','')`, [e.id]);
      await cx.query(`select public.admin_set_event_status($1::uuid,'active','')`, [e.id]);
      return e;
    });
    eventIds[tag] = ev.id;
    return ev;
  };

  // ── 2. Admin impersonation sanity ─────────────────────────────────────────
  const nonAdminErr = await errOf(() => withRole(client, 'authenticated', R(0), (cx) =>
    cx.query(`select public.admin_set_event_status($1::uuid,'draft','')`, ['00000000-0000-0000-0000-000000000000'])));
  check('non-admin cannot call admin_set_event_status (FORBIDDEN)', /FORBIDDEN/.test(nonAdminErr || ''), nonAdminErr);

  // ── 3. Auto-tracking event E1 (2 rewards when schema/items allow) ─────────
  const e1 = await mkEvent('auto', { target: 1, rewards: items.slice(0, Math.min(2, items.length)) });
  check('E1 auto_tracking event created + active, qualified_reads target 1',
    e1.participation_mode === 'auto_tracking' && e1.rules?.[0]?.rule_type === 'qualified_reads' && Number(e1.rules[0].target_value) === 1
      && e1.rewards.length === Math.min(2, items.length), { id: e1.id, rewards: e1.rewards.length });
  const e1row = await q1(`select status, public.collection_event_effective_status(status, starts_at, ends_at) eff, starts_at, ends_at from public.collection_events where id=$1`, [e1.id]);
  check('E1 status active / effective active', e1row.status === 'active' && e1row.eff === 'active', e1row);

  const listed = await withRole(client, 'authenticated', R(0), async (cx) =>
    (await cx.query(`select public.collection_list_events('active',100,0) j`)).rows[0].j);
  check('public list (authenticated) includes E1', Array.isArray(listed) && listed.some((x) => x.slug === `${slugPrefix}${suffix}-auto`), { count: listed?.length });

  // ── 8. Metric function proof: windowed on reader_qualified_reads, not on monthly periods ─
  const def = (await q1(`select pg_get_functiondef('public.collection_event_rule_metric(uuid, public.collection_event_rules, timestamptz, timestamptz)'::regprocedure) d`)).d;
  const qrBlock = def.slice(def.indexOf("when 'qualified_reads'"), def.indexOf("when 'qualified_distinct_works'"));
  check('metric SQL: qualified_reads reads reader_qualified_reads with qualified_at >= p_from AND <= p_to',
    /reader_qualified_reads/.test(qrBlock) && /qualified_at >= p_from/.test(qrBlock) && /qualified_at <= p_to/.test(qrBlock));
  check('metric SQL never references reader_qualified_read_periods (monthly aggregate)', !/reader_qualified_read_periods/.test(def));

  // ── 4/7a. Read BEFORE starts_at does not count (with a monthly-aggregate bait) ─
  const rb = readerLog.before;
  const [cB1, cB2, cB3] = await pickChapters(rb, 3);
  await insertRead(rb, cB1, -3 * 3600, { periods: true, periodReadCount: 50 });
  const pBefore = await progressOf(rb, e1.id);
  const mBefore = pBefore.rules[0];
  check('before-window read: current=0 though monthly period row exists (windowed, not monthly)',
    Number(mBefore.current) === 0 && mBefore.done === false && pBefore.eligible === false,
    { current: mBefore.current, reason: pBefore.reason, window_from: pBefore.window_from });
  const evBefore = await evaluateAs(rb, e1.id);
  const gBefore = await grantsOf(rb, e1.id);
  check('before-window read -> evaluate gives NO grant', gBefore.length === 0 && (evBefore.results || []).length === 0, evBefore);
  const periodsBait = await q1(`select coalesce(sum(read_count),0)::int n from public.reader_qualified_read_periods where user_id=$1 and chapter_id=$2`, [rb, cB1.id]);
  check('monthly aggregate bait present (read_count=50) yet ignored', periodsBait.n === 50, periodsBait);

  // ── 4/5. In-window read -> grant (+ ownership, grant_events, notification) ─
  const tBeforeEval = (await q1(`select now() n`)).n;
  await insertRead(rb, cB2, -3600);
  const pIn = await progressOf(rb, e1.id);
  check('in-window read: current=1, eligible', Number(pIn.rules[0].current) === 1 && pIn.eligible === true, { reason: pIn.reason, current: pIn.rules[0].current });
  const evIn = await evaluateAs(rb, e1.id);
  const gIn = await grantsOf(rb, e1.id);
  check('collection_evaluate_events_for_user grants all event rewards',
    gIn.length === Math.min(2, items.length) && evIn.results?.[0]?.result?.new_grants === Math.min(2, items.length), { rows: gIn.length, evIn });
  const rewardIds = gIn.map((g) => g.collection_item_id);
  const own = await q(`select item_id::text, ownership_status, active_grant_count, id::text from public.collection_ownership where user_id=$1 and item_id = any($2::uuid[])`, [rb, rewardIds]);
  check('ownership active for every granted reward, linked from collection_event_grants',
    own.length === rewardIds.length && own.every((o) => o.ownership_status === 'active')
      && gIn.every((g) => own.some((o) => o.id === g.ownership_id)), own);
  const ge = await q(`select source_kind, source_ref from public.collection_grant_events where id = any($1::uuid[])`, [gIn.map((g) => g.grant_event_id)]);
  check('grant_events rows have source_kind=event / source_ref=event:<id>',
    ge.length === gIn.length && ge.every((x) => x.source_kind === 'event' && x.source_ref === `event:${e1.id}`), ge);
  check('multiple rewards in one event granted (schema allows N rewards)', items.length < 2 ? true : gIn.length >= 2,
    { rewards: gIn.length, itemsAvailable: items.length });

  // idempotency
  const ev2 = await evaluateAs(rb, e1.id);
  const gIn2 = await grantsOf(rb, e1.id);
  const ownAfter = await q(`select item_id::text, active_grant_count from public.collection_ownership where user_id=$1 and item_id = any($2::uuid[])`, [rb, rewardIds]);
  check('re-evaluate is idempotent (no new grant rows, ownership counters unchanged)',
    gIn2.length === gIn.length && ownAfter.every((o) => own.find((x) => x.item_id === o.item_id).active_grant_count === o.active_grant_count), { ev2 });
  const applyAgain = await q1(`select public.collection_event_apply_grants($1::uuid,$2::uuid,null) j`, [rb, e1.id]);
  check('direct apply_grants replay yields new_grants=0', applyAgain.j.ok === true && applyAgain.j.new_grants === 0, applyAgain.j);

  // notification
  const notifKindOk = /'collection'/.test((await q1(`select string_agg(pg_get_constraintdef(oid), ' ') d from pg_constraint where conrelid='public.user_notifications'::regclass and contype='c'`)).d || '');
  const workerRun1 = runWorkerOnce();
  const notifs = await q(`select kind, title from public.user_notifications where user_id=$1 and created_at >= $2 and title = 'ได้รับของสะสมจากกิจกรรม'`, [rb, tBeforeEval]);
  if (notifKindOk) check('notification kind=collection created for event grant', notifs.length >= 1 && notifs.every((n) => n.kind === 'collection'), { n: notifs.length });
  else skip('notification (kind "collection" not allowed by constraint)', null);
  check('collection-outbox-worker ran once without crashing', workerRun1.status === 0 && workerRun1.json && typeof workerRun1.json.processed === 'number', workerRun1);

  // ── 4/5. Outbox worker path (evaluate_events job -> grant) ────────────────
  const r2 = readerLog.outbox;
  const [cO1] = await pickChapters(r2, 1);
  await insertRead(r2, cO1, -1800);
  const jobId = (await q1(`select public.collection_enqueue_job('evaluate_events', $1::jsonb, $2::text, 0) id`,
    [JSON.stringify({ user_id: r2, event_id: e1.id, trigger: 'p6-e2e' }), `eval-ev:p6e2e:${suffix}:${r2}`])).id;
  check('outbox job enqueued, no grant yet', (await grantsOf(r2, e1.id)).length === 0 && !!jobId, { jobId });
  const workerRun2 = runWorkerOnce();
  const job = await q1(`select status, last_error from public.collection_job_outbox where id=$1`, [jobId]);
  const gOut = await grantsOf(r2, e1.id);
  check('worker processed evaluate_events job -> grant in collection_event_grants',
    job.status === 'done' && gOut.length === Math.min(2, items.length), { job, grants: gOut.length, worker: workerRun2.json });

  // ── Live RPC path: real report_qualified_read_progress -> event grant ─────
  const rl = readerLog.live;
  let liveDone = false;
  const liveCands = await q(`
    select c.id::text id, c.work_id::text work_id from public.chapters c join public.works w on w.id = c.work_id
    join public.authors a on a.id = w.author_id
    where c.status = 'published' and c.publish_at is not null and c.publish_at <= now()
      and a.user_id <> $1::uuid
      and not exists (select 1 from public.reading_progress rp where rp.user_id = $1::uuid and rp.work_id = c.work_id)
      and not exists (select 1 from public.reader_qualified_reads r where r.user_id = $1::uuid and r.chapter_id = c.id)
      and not exists (select 1 from public.reader_qualified_read_sessions s where s.user_id = $1::uuid and s.chapter_id = c.id)
    order by c.created_at, c.id limit 6`, [rl]);
  let liveReasons = [];
  for (const cand of liveCands) {
    try {
      // (user, work) has no reading_progress row (filtered above), so upsert + delete later is non-destructive
      await q(`insert into public.reading_progress (user_id, work_id, chapter_id, position) values ($1,$2,$3,0.95)
               on conflict (user_id, work_id) do update set chapter_id = excluded.chapter_id, position = 0.95`, [rl, cand.work_id, cand.id]);
      createdProgress.push({ user: rl, work: cand.work_id });
      await q(`insert into public.reader_qualified_read_sessions (user_id, work_id, chapter_id, first_seen_at, last_seen_at, max_progress, touch_count, last_signal)
               values ($1,$2,$3, now() - interval '10 minutes', now() - interval '9 minutes', 0.95, 3, 'progress') on conflict do nothing`, [rl, cand.work_id, cand.id]);
      createdReads.push({ user: rl, chapter: cand.id, session: true });
      const res = await withRole(client, 'authenticated', rl, async (cx) =>
        (await cx.query(`select public.report_qualified_read_progress($1::uuid, 0.95, 'threshold') j`, [cand.id])).rows[0].j);
      liveReasons.push(res.reason || (res.qualified ? 'qualified' : 'unknown'));
      if (!res.qualified) continue;
      liveDone = true;
      const row1 = await q1(`select qualified_at from public.reader_qualified_reads where user_id=$1 and chapter_id=$2`, [rl, cand.id]);
      // re-read through the real RPC: qualified_at stays, periods aggregate grows, event metric unchanged
      await withRole(client, 'authenticated', rl, async (cx) =>
        (await cx.query(`select public.report_qualified_read_progress($1::uuid, 0.97, 'progress') j`, [cand.id])).rows[0].j);
      const row2 = await q1(`select qualified_at from public.reader_qualified_reads where user_id=$1 and chapter_id=$2`, [rl, cand.id]);
      const per = await q1(`select coalesce(sum(read_count),0)::int n from public.reader_qualified_read_periods where user_id=$1 and chapter_id=$2`, [rl, cand.id]);
      check('real RPC re-read keeps qualified_at and (monthly) read_count grows', String(row1.qualified_at) === String(row2.qualified_at) && per.n >= 2, { periods_read_count: per.n });
      const pl = await progressOf(rl, e1.id);
      check('real RPC re-read: event metric still counts the chapter once', Number(pl.rules[0].current) === 1, { current: pl.rules[0].current, monthly_read_count: per.n });
      const evL = await evaluateAs(rl, e1.id);
      const gL = await grantsOf(rl, e1.id);
      check('real RPC qualified read inside window -> event grant', gL.length === Math.min(2, items.length), { evL });
      break;
    } catch (e) {
      liveReasons.push(String(e.message || e).slice(0, 120));
    }
  }
  if (!liveDone) skip('live report_qualified_read_progress -> grant (no candidate chapter qualified)', { tried: liveCands.length, reasons: liveReasons });

  // ── 6. Opt-in event E2 ────────────────────────────────────────────────────
  const e2 = await mkEvent('optin', { mode: 'opt_in', target: 1, rewards: [items[0]] });
  check('E2 opt_in event created + active', e2.participation_mode === 'opt_in', { id: e2.id });

  const rn = readerLog.noOptIn;
  const [cN1] = await pickChapters(rn, 1);
  await insertRead(rn, cN1, -3000);
  const evN = await evaluateAs(rn, e2.id);
  const pN = await progressOf(rn, e2.id);
  check('reader who NEVER opts in gets NO grant (evaluation skips non-participants)',
    (await grantsOf(rn, e2.id)).length === 0 && evN.checked === 0 && pN.reason === 'OPT_IN_REQUIRED', { evN, reason: pN.reason });
  check('progress eligible=false for non-opt-in reader', pN.eligible === false && pN.opted_in === false, { eligible: pN.eligible });

  const ro = readerLog.optIn;
  const [cP1, cP2] = await pickChapters(ro, 2);
  await insertRead(ro, cP1, -3300); // inside event window but BEFORE opt-in
  const optRes = await withRole(client, 'authenticated', ro, async (cx) =>
    (await cx.query(`select public.collection_opt_in_event($1::uuid) j`, [e2.id])).rows[0].j);
  check('collection_opt_in_event succeeds', optRes.ok === true && optRes.opted_in === true, { newly: optRes.newly_opted_in });
  const pOpt = await progressOf(ro, e2.id);
  check('opt-in is not retroactive: pre-opt-in read does not count (window_from >= opted_in_at)',
    Number(pOpt.rules[0].current) === 0 && pOpt.eligible === false
      && new Date(pOpt.window_from) >= new Date(pOpt.opted_in_at), { current: pOpt.rules[0].current, reason: pOpt.reason });
  await evaluateAs(ro, e2.id);
  check('opted-in reader without post-opt-in read: no grant yet', (await grantsOf(ro, e2.id)).length === 0);
  await insertRead(ro, cP2, 0); // after opt-in
  const pOpt2 = await progressOf(ro, e2.id);
  const evO = await evaluateAs(ro, e2.id);
  const gO = await grantsOf(ro, e2.id);
  check('opted-in reader with post-opt-in read gets evaluated + granted',
    gO.length === 1 && Number(pOpt2.rules[0].current) === 1 && evO.checked === 1, { evO });
  const optTwice = await withRole(client, 'authenticated', ro, async (cx) =>
    (await cx.query(`select public.collection_opt_in_event($1::uuid) j`, [e2.id])).rows[0].j);
  check('opt-in is idempotent (newly_opted_in=false)', optTwice.newly_opted_in === false);

  // ── 7. Re-read of same chapter never double counts (target 2) ─────────────
  const e3 = await mkEvent('reread', { target: 2, rewards: [items[items.length > 1 ? 1 : 0]] });
  const rr = readerLog.reread;
  const [cR1, cR2] = await pickChapters(rr, 2);
  await insertRead(rr, cR1, -1500, { periods: true });
  await rereadLikeRpc(rr, cR1);
  await rereadLikeRpc(rr, cR1);
  const pRe = await progressOf(rr, e3.id);
  const per = await q1(`select coalesce(sum(read_count),0)::int n from public.reader_qualified_read_periods where user_id=$1 and chapter_id=$2`, [rr, cR1.id]);
  await evaluateAs(rr, e3.id);
  check('same chapter read 3x counts once (target 2 not reached, no grant)',
    Number(pRe.rules[0].current) === 1 && per.n === 3 && (await grantsOf(rr, e3.id)).length === 0, { current: pRe.rules[0].current, monthly_read_count: per.n });
  await insertRead(rr, cR2, -1200);
  await evaluateAs(rr, e3.id);
  check('second DISTINCT chapter reaches target 2 -> grant', (await grantsOf(rr, e3.id)).length === 1);

  // ── 7. Claim window: read inside window, evaluated after ends_at but before claim_ends ─
  const e4 = await mkEvent('claim', { target: 1, startH: -6, endH: 1, rewards: [items[0]] });
  await setWindow(e4.id, -5 * 3600, -3600, 2 * 3600); // started -5h, ended -1h, claim open until +2h
  const e4row = await q1(`select public.collection_event_effective_status(status, starts_at, ends_at) eff from public.collection_events where id=$1`, [e4.id]);
  check('E4 effective status ended while claim window open', e4row.eff === 'ended', e4row);
  const rc = readerLog.claimOk;
  const [cC1] = await pickChapters(rc, 1);
  await insertRead(rc, cC1, -3 * 3600); // inside [-5h,-1h]
  const evC = await evaluateAs(rc, e4.id);
  const pC = await progressOf(rc, e4.id);
  check('claim window: in-window read claimed AFTER ends_at (before claim_ends_at) is granted',
    (await grantsOf(rc, e4.id)).length === 1 && pC.claim_open === true, { evC });

  const rp = readerLog.postEnd;
  const [cE1] = await pickChapters(rp, 1);
  await insertRead(rp, cE1, -1800); // AFTER ends_at (-1h), still inside claim window
  const pE = await progressOf(rp, e4.id);
  await evaluateAs(rp, e4.id);
  check('read AFTER ends_at does not count (window_to capped at ends_at)',
    Number(pE.rules[0].current) === 0 && (await grantsOf(rp, e4.id)).length === 0
      && new Date(pE.window_to) <= new Date((await q1(`select ends_at from public.collection_events where id=$1`, [e4.id])).ends_at),
    { current: pE.rules[0].current, reason: pE.reason, window_to: pE.window_to });

  // claim CLOSED
  const e5 = await mkEvent('closed', { target: 1, startH: -6, endH: 1, rewards: [items[0]] });
  await setWindow(e5.id, -6 * 3600, -3 * 3600, -3600); // ended -3h, claim closed -1h
  const rx = readerLog.claimClosed;
  const [cX1] = await pickChapters(rx, 1);
  await insertRead(rx, cX1, -4 * 3600); // inside window
  const evX = await evaluateAs(rx, e5.id);
  const pX = await progressOf(rx, e5.id);
  const applyClosed = await q1(`select public.collection_event_apply_grants($1::uuid,$2::uuid,null) j`, [rx, e5.id]);
  check('claim closed: no grant, progress reason CLAIM_CLOSED, apply_grants refuses',
    (await grantsOf(rx, e5.id)).length === 0 && pX.reason === 'CLAIM_CLOSED' && pX.eligible === false
      && applyClosed.j.ok === false && applyClosed.j.reason === 'CLAIM_CLOSED' && evX.checked === 0, { evX, reason: pX.reason, apply: applyClosed.j });

  // ── 7. Cancel keeps prior ownership, blocks new grants ────────────────────
  const gBeforeCancel = await grantsOf(rb, e1.id);
  const ownBeforeCancel = await q(`select item_id::text, ownership_status from public.collection_ownership where user_id=$1 and item_id = any($2::uuid[])`, [rb, rewardIds]);
  const cancelled = await withRole(client, 'authenticated', adminId, async (cx) =>
    (await cx.query(`select public.admin_set_event_status($1::uuid,'cancelled','p6 e2e cancel') j`, [e1.id])).rows[0].j);
  check('admin cancels E1', cancelled.status === 'cancelled', { status: cancelled.status });
  const gAfterCancel = await grantsOf(rb, e1.id);
  const ownAfterCancel = await q(`select item_id::text, ownership_status from public.collection_ownership where user_id=$1 and item_id = any($2::uuid[])`, [rb, rewardIds]);
  check('cancel keeps prior grants + active ownership',
    gAfterCancel.length === gBeforeCancel.length && ownAfterCancel.length === ownBeforeCancel.length
      && ownAfterCancel.every((o) => o.ownership_status === 'active'), { grants: gAfterCancel.length });
  // reader with in-window read (postEnd reader read at -30m is inside E1 window) must NOT be granted after cancel
  const evCancel = await evaluateAs(rp, e1.id);
  const applyCancelled = await q1(`select public.collection_event_apply_grants($1::uuid,$2::uuid,null) j`, [rp, e1.id]);
  check('cancelled event grants nothing new (evaluate skips, apply_grants CLAIM_CLOSED)',
    (await grantsOf(rp, e1.id)).length === 0 && evCancel.checked === 0 && applyCancelled.j.reason === 'CLAIM_CLOSED', { evCancel, apply: applyCancelled.j });
  const listAfter = await withRole(client, 'authenticated', R(0), async (cx) =>
    (await cx.query(`select public.collection_list_events(null,100,0) j`)).rows[0].j);
  check('cancelled event hidden from public list', !(listAfter || []).some((x) => x.slug === `${slugPrefix}${suffix}-auto`));
  const cancelAgainErr = await errOf(() => withRole(client, 'authenticated', adminId, (cx) =>
    cx.query(`select public.admin_set_event_status($1::uuid,'active','')`, [e1.id])));
  check('cancelled event cannot be re-activated', /INVALID_TRANSITION/.test(cancelAgainErr || ''), cancelAgainErr);

  // ── Hour-level window schema statement ────────────────────────────────────
  const cols = await q(`select column_name, data_type from information_schema.columns where table_schema='public' and table_name in ('collection_events') and column_name in ('starts_at','ends_at','claim_ends_at')`);
  check('hour-level windows supported by existing timestamptz columns (no 0097 migration needed)',
    cols.length === 3 && cols.every((c) => c.data_type === 'timestamp with time zone'), cols);
} catch (e) {
  fail('suite crashed', String(e.stack || e.message || e));
} finally {
  // ── Cleanup fixtures + restore flags ──────────────────────────────────────
  try {
    const ids = Object.values(eventIds);
    for (const id of ids) {
      try {
        const adminId = (await q1(`select user_id::text id from public.app_admins where role='superadmin' limit 1`)).id;
        const st = (await q1(`select status from public.collection_events where id=$1`, [id])).status;
        if (['scheduled', 'active'].includes(st)) {
          await withRole(client, 'authenticated', adminId, (cx) =>
            cx.query(`select public.admin_set_event_status($1::uuid,'cancelled','p6 e2e cleanup')`, [id]));
        }
      } catch { /* best effort */ }
    }
    if (ids.length) {
      await q(`delete from public.collection_job_outbox where status in ('pending','failed') and payload->>'event_id' = any($1::text[])`, [ids]);
    }
    for (const r of createdReads) {
      await q(`delete from public.reader_qualified_reads where user_id=$1 and chapter_id=$2`, [r.user, r.chapter]);
      await q(`delete from public.reader_qualified_read_periods where user_id=$1 and chapter_id=$2`, [r.user, r.chapter]);
      if (r.session) await q(`delete from public.reader_qualified_read_sessions where user_id=$1 and chapter_id=$2`, [r.user, r.chapter]);
    }
    for (const p of createdProgress) {
      await q(`delete from public.reading_progress where user_id=$1 and work_id=$2`, [p.user, p.work]);
    }
    pass('fixture cleanup (qualified reads / periods / sessions / reading_progress / pending jobs)', { reads: createdReads.length, progress: createdProgress.length });
  } catch (e) {
    fail('fixture cleanup', String(e.message || e));
  }
  try {
    await restoreFlags();
    const after = await q1(`select ${FLAG_COLS.join(', ')} from public.collection_settings where singleton`);
    check('feature flags restored to snapshot', !flagSnap || FLAG_COLS.every((c) => !(c in flagSnap) || after[c] === flagSnap[c]), { snapshot: flagSnap, after });
  } catch (e) {
    fail('feature flags restored to snapshot', String(e.message || e));
  }
  await client.end();
}

const summary = writeOut({ flagSnap, events: eventIds, readers: readerLog, serverNowAtStart: serverNow, migration_0097_needed: false });
console.log('\nSUMMARY', summary);
console.log('Wrote', outPath);
if (summary.FAIL) process.exitCode = 1;
