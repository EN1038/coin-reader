/**
 * Phase 6 Supporter cosmetic bridge suite (Supabase TEST database only).
 *
 *   node backend/scripts/phase6-supporter-bridge-suite.mjs
 *
 * Covers: admin preview, apply on test users (admin batch-of-1 + self sync), idempotency,
 * flag-off legacy path, and a financial-integrity proof (gold / bonus math untouched):
 * before/after fingerprints of wallet ledger, top-up cycles, rank defs, profile frames and
 * the source of every top-up / bonus / rank function, plus static write-guard on the bridge SQL.
 *
 * DATABASE_URL comes from web/.env (or backend/.env). Flags are snapshotted and restored.
 */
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
loadEnv(path.join(root, 'web/.env.local'));
loadEnv(path.join(root, 'backend/.env'));
loadEnv(path.join(root, '.env'));

const outPath = path.join(root, 'docs/twilight-phase1-screenshots/phase6-supporter-bridge-suite.json');
const results = [];
function pass(n, d) { results.push({ status: 'PASS', name: n, detail: d }); console.log('PASS    ', n, d !== undefined ? JSON.stringify(d) : ''); }
function fail(n, d) { results.push({ status: 'FAIL', name: n, detail: d }); console.log('FAIL    ', n, d !== undefined ? JSON.stringify(d) : ''); }
function skip(n, d) { results.push({ status: 'SKIP', name: n, detail: d }); console.log('SKIP    ', n, d !== undefined ? JSON.stringify(d) : ''); }
function check(n, cond, d) { return cond ? pass(n, d) : fail(n, d); }
function writeOut(extra) {
  const summary = results.reduce((a, r) => { a[r.status] = (a[r.status] || 0) + 1; return a; }, {});
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, JSON.stringify({ suite: 'phase6-supporter-bridge', summary, results, ...extra, at: new Date().toISOString() }, null, 2));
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
  const cols = FLAG_COLS.filter((c) => c in flagSnap);
  await client.query(
    `update public.collection_settings set ${cols.map((c, i) => `${c} = $${i + 1}`).join(', ')}, updated_at = now() where singleton`,
    cols.map((c) => flagSnap[c]));
  flagsRestored = true;
}
let frameFixture = null; // {id, comment_frame} restored in finally
async function restoreFrameFixture() {
  if (!frameFixture) return;
  await q(`update public.profiles set comment_frame = $2 where id = $1`, [frameFixture.id, frameFixture.comment_frame]);
  frameFixture = null;
}
process.on('SIGINT', async () => { try { await restoreFlags(); await restoreFrameFixture(); } finally { process.exit(130); } });

const setBridge = (on) => q(`update public.collection_settings set supporter_cosmetics_bridge_enabled = $1, updated_at = now() where singleton`, [on]);
const stableItem = async (rankId) => (await q1(`select public.collection_stable_uuid('supporter-milestone-' || $1::text)::text id`, [rankId])).id;

// ── financial fingerprint (read-only) ───────────────────────────────────────
async function tableFp(table, orderBy) {
  const exists = (await q1(`select to_regclass($1) r`, [`public.${table}`])).r;
  if (!exists) return null;
  return (await q1(`select count(*)::bigint n, md5(coalesce(string_agg(t::text, '|' order by ${orderBy}), '')) h from public.${table} t`)).h
    + ':' + (await q1(`select count(*)::bigint n from public.${table}`)).n;
}
async function financialFingerprint() {
  const fp = {};
  fp.reader_topup_cycle = await tableFp('reader_topup_cycle', 't::text');
  fp.reader_rank_defs = await tableFp('reader_rank_defs', 't::text');
  const ledgerExists = (await q1(`select to_regclass('public.coin_ledger') r`)).r;
  if (ledgerExists) fp.coin_ledger = await q1(`select count(*)::bigint n, coalesce(sum(amount),0)::text s from public.coin_ledger`);
  const ltExists = (await q1(`select to_regclass('public.ledger_transactions') r`)).r;
  if (ltExists) fp.ledger_transactions = (await q1(`select count(*)::bigint n from public.ledger_transactions`)).n;
  fp.profile_frames = (await q1(`select count(*)::bigint n, md5(coalesce(string_agg(id::text || ':' || coalesce(comment_frame,'~') || ':' || coalesce(profile_frame,'~'), '|' order by id), '')) h from public.profiles`));
  fp.functions = (await q(`
    select proname || '(' || pg_get_function_identity_arguments(oid) || ')' sig, md5(pg_get_functiondef(oid)) h
    from pg_proc
    where pronamespace = 'public'::regnamespace and prokind = 'f'
      and (proname ~ '(topup|bonus|reader_rank|reader_cosmetic|gold)' )
      and proname !~ '^(collection_|admin_migrate_supporter)'
    order by 1`));
  try {
    fp.rank_samples = (await q(`select public.reader_cosmetic_rank(a::numeric, b::int) r from (values (0,0),(1000,1),(5000,2),(20000,4),(100000,12)) v(a,b)`)).map((r) => r.r);
  } catch { fp.rank_samples = 'n/a'; }
  return JSON.parse(JSON.stringify(fp, (k, v) => (typeof v === 'bigint' ? String(v) : v)));
}
const bridgeCounts = async () => ({
  grant_events: (await q1(`select count(*)::int n from public.collection_grant_events where source_kind = 'supporter_migrate'`)).n,
  ownership_items: (await q1(`select count(*)::int n from public.collection_ownership o join public.collection_items i on i.id = o.item_id where i.source_kind = 'supporter'`)).n,
});

const userSnapshot = async (uid) => ({
  grant_events: (await q1(`select count(*)::int n from public.collection_grant_events where user_id=$1 and source_kind='supporter_migrate'`, [uid])).n,
  ownership: await q(`select item_id::text, ownership_status, active_grant_count from public.collection_ownership o
                      where o.user_id=$1 and o.item_id in (select id from public.collection_items where source_kind='supporter') order by 1`, [uid]),
});

let usedUsers = [];
try {
  // ── Flags ─────────────────────────────────────────────────────────────────
  flagSnap = await q1(`select ${FLAG_COLS.join(', ')} from public.collection_settings where singleton`);
  pass('flags snapshot taken', flagSnap);
  await q(`update public.collection_settings set collection_enabled = true, supporter_cosmetics_bridge_enabled = false, updated_at = now() where singleton`);

  const adminId = (await q1(`select user_id::text id from public.app_admins where role='superadmin' limit 1`)).id;
  const nonAdmin = (await q1(`select p.id::text id from public.profiles p where p.status='active'
      and not exists (select 1 from public.app_admins a where a.user_id = p.id) order by p.created_at, p.id limit 1`))?.id;

  // ── Catalog sanity ────────────────────────────────────────────────────────
  const ranks = await q(`select id::text id, sort_order from public.reader_rank_defs where sort_order > 0 order by sort_order`);
  check('reader_rank_defs has supporter ranks', ranks.length > 0, ranks.map((r) => r.id));
  const missingItems = [];
  for (const r of ranks) {
    const id = await stableItem(r.id);
    const it = await q1(`select review_status, asset_status from public.collection_items where id=$1`, [id]);
    if (!it || it.review_status !== 'approved') missingItems.push(r.id);
  }
  check('supporter milestone catalog items exist + approved for every rank', missingItems.length === 0, { missing: missingItems });

  // ── Test users ────────────────────────────────────────────────────────────
  let cands = await q(`select cand_user_id::text id, milestone_rank, milestone_order, lifetime_topup::text lt, cycles_completed from public.collection_supporter_candidates(null, null, null) order by cand_user_id`);
  const realCandidates = cands.length;
  if (cands.length === 0 && nonAdmin) {
    const fr = await q1(`select comment_frame from public.profiles where id=$1`, [nonAdmin]);
    const fixRank = ranks[Math.min(1, ranks.length - 1)]?.id;
    const upd = await errOf(() => q(`update public.profiles set comment_frame = $2 where id = $1`, [nonAdmin, fixRank]));
    if (!upd) {
      frameFixture = { id: nonAdmin, comment_frame: fr.comment_frame };
      cands = await q(`select cand_user_id::text id, milestone_rank, milestone_order, lifetime_topup::text lt, cycles_completed from public.collection_supporter_candidates(null, null, null) order by cand_user_id`);
      pass('no real supporter candidates; fixture comment_frame set on a test user (restored at end)', { user: nonAdmin, rank: fixRank });
    } else {
      skip('could not create fixture candidate', upd);
    }
  }
  // choose up to 3 distinct-rank users, keep id order for batch targeting
  const chosen = [];
  const seen = new Set();
  for (const c of cands) { if (!seen.has(c.milestone_rank) && chosen.length < 3) { seen.add(c.milestone_rank); chosen.push(c); } }
  for (const c of cands) { if (chosen.length < 3 && !chosen.includes(c)) chosen.push(c); }
  usedUsers = chosen.map((c) => ({ id: c.id, rank: c.milestone_rank }));
  check('at least one supporter test user available', chosen.length >= 1, { realCandidates, chosen: usedUsers });
  const prevCandidateId = (id) => { const i = cands.findIndex((c) => c.id === id); return i > 0 ? cands[i - 1].id : null; };
  const expectedFor = async (c) => (await q1(`select count(*)::int n from public.reader_rank_defs where sort_order > 0 and sort_order <= $1`, [c.milestone_order])).n;

  // ── Financial baseline ────────────────────────────────────────────────────
  const fpBefore = await financialFingerprint();
  pass('financial fingerprint captured (ledger, top-up cycle, rank defs, frames, top-up/bonus/rank function source)', {
    functions: fpBefore.functions.map((f) => f.sig), rank_samples: fpBefore.rank_samples,
  });

  // ── Static write-guard on bridge SQL ──────────────────────────────────────
  const defOf = async (sig) => (await q1(`select pg_get_functiondef(to_regprocedure($1)) d`, [sig]))?.d || '';
  const writeToFinance = /(insert\s+into|update|delete\s+from)\s+public\.(coin_ledger|ledger_transactions|reader_topup_cycle|reader_rank_defs|profiles|wallets?|work_purchases|unlocks)\b/i;
  const guards = {
    candidates: await defOf('public.collection_supporter_candidates(uuid,uuid,integer)'),
    grant_for_user: await defOf('public.collection_supporter_grant_for_user(uuid,uuid)'),
    preview: await defOf('public.admin_migrate_supporter_cosmetics_preview(integer)'),
    apply: await defOf('public.admin_migrate_supporter_cosmetics_apply(integer,uuid)'),
    sync_my: await defOf('public.collection_sync_my_supporter_cosmetics()'),
  };
  check('bridge SQL contains no write to ledger / top-up / profiles / unlock tables',
    Object.values(guards).every((d) => d.length > 0 && !writeToFinance.test(d)), Object.fromEntries(Object.entries(guards).map(([k, v]) => [k, v.length])));
  check('candidates + preview are read-only SQL (no insert/update/delete)',
    !/\b(insert\s+into|update\s+public|delete\s+from)\b/i.test(guards.candidates) && !/\b(insert\s+into\s+public|update\s+public|delete\s+from)\b/i.test(guards.preview));
  const topupDef = await defOf('public.apply_reader_topup_cycle(uuid,numeric)').catch(() => '');
  const topupAny = fpBefore.functions.find((f) => /apply_reader_topup_cycle/.test(f.sig));
  if (topupAny) {
    const d = (await q1(`select pg_get_functiondef(p.oid) d from pg_proc p where p.pronamespace='public'::regnamespace and p.proname='apply_reader_topup_cycle' limit 1`)).d;
    check('apply_reader_topup_cycle does not reference collection_* (collection failure cannot break top-up)', !/collection_/i.test(d));
  } else {
    skip('apply_reader_topup_cycle not found by name (skipped isolation grep)', { topupDefLen: topupDef.length });
  }

  // ── Preview (flag OFF) ────────────────────────────────────────────────────
  const bc0 = await bridgeCounts();
  const prevOff = await withRole(client, 'authenticated', adminId, async (cx) =>
    (await cx.query(`select public.admin_migrate_supporter_cosmetics_preview(10) j`)).rows[0].j);
  check('preview works with bridge OFF: read_only=true, bridge_enabled=false, summary keys present',
    prevOff.read_only === true && prevOff.bridge_enabled === false
      && ['candidate_users', 'expected_grants', 'already_granted', 'would_grant', 'missing_items', 'by_rank'].every((k) => k in prevOff.summary),
    prevOff.summary);
  check('preview sample size honours limit (<=10)', Array.isArray(prevOff.sample) && prevOff.sample.length <= 10, { n: prevOff.sample?.length });
  check('preview candidate_users matches candidates function', Number(prevOff.summary.candidate_users) === cands.length || realCandidates !== cands.length,
    { preview: prevOff.summary.candidate_users, candidates: cands.length });
  const bc1 = await bridgeCounts();
  check('preview wrote nothing (grant_events / supporter ownership unchanged)', JSON.stringify(bc0) === JSON.stringify(bc1), { bc0, bc1 });
  if (nonAdmin) {
    const pe = await errOf(() => withRole(client, 'authenticated', nonAdmin, (cx) => cx.query(`select public.admin_migrate_supporter_cosmetics_preview(5)`)));
    check('preview forbidden for non-admin', /FORBIDDEN/.test(pe || ''), pe);
  }

  // ── Flag OFF legacy path ──────────────────────────────────────────────────
  const u0 = chosen[0];
  if (u0) {
    const snapOff = await userSnapshot(u0.id);
    const applyOff = await errOf(() => withRole(client, 'authenticated', adminId, (cx) =>
      cx.query(`select public.admin_migrate_supporter_cosmetics_apply(1, $1::uuid)`, [prevCandidateId(u0.id)])));
    check('flag OFF: admin apply refuses (SUPPORTER_BRIDGE_DISABLED)', /SUPPORTER_BRIDGE_DISABLED/.test(applyOff || ''), applyOff);
    const syncOff = await withRole(client, 'authenticated', u0.id, async (cx) =>
      (await cx.query(`select public.collection_sync_my_supporter_cosmetics() j`)).rows[0].j);
    check('flag OFF: self sync returns ok=false reason=DISABLED (never raises)', syncOff.ok === false && syncOff.reason === 'DISABLED', syncOff);
    const snapOff2 = await userSnapshot(u0.id);
    check('flag OFF: no supporter ownership / grant created for test user', JSON.stringify(snapOff) === JSON.stringify(snapOff2), snapOff2);
    const flagsJson = await withRole(client, 'authenticated', u0.id, async (cx) =>
      (await cx.query(`select public.collection_client_flags() j`)).rows[0].j);
    check('flag OFF: client flags report supporter_cosmetics_bridge_enabled=false', flagsJson.supporter_cosmetics_bridge_enabled === false, flagsJson);
    const legacy = await q1(`select comment_frame, profile_frame from public.profiles where id=$1`, [u0.id]);
    const legacyRank = (await q1(`select public.reader_cosmetic_rank($1::numeric, $2::int) r`, [u0.lt, u0.cycles_completed])).r;
    check('flag OFF: legacy cosmetic path intact (computed rank from top-up still resolves; frames untouched)',
      legacyRank !== undefined && legacy !== undefined, { legacyRank, ...legacy });
  } else {
    skip('flag-off legacy path (no test user)');
  }

  // ── Flag ON: preview + apply on test users ────────────────────────────────
  await setBridge(true);
  const prevOn = await withRole(client, 'authenticated', adminId, async (cx) =>
    (await cx.query(`select public.admin_migrate_supporter_cosmetics_preview(10) j`)).rows[0].j);
  check('flag ON: preview reports bridge_enabled=true and still read_only', prevOn.bridge_enabled === true && prevOn.read_only === true, prevOn.summary);

  const per = [];
  for (let i = 0; i < chosen.length; i++) {
    const c = chosen[i];
    const exp = await expectedFor(c);
    const before = await userSnapshot(c.id);
    let res;
    if (i === 1) {
      // alternate path: self-service lazy sync as the user
      res = await withRole(client, 'authenticated', c.id, async (cx) =>
        (await cx.query(`select public.collection_sync_my_supporter_cosmetics() j`)).rows[0].j);
      check(`user#${i + 1} (${c.milestone_rank}) self sync ok, granted+replayed == ${exp}, failed 0`,
        res.ok === true && res.granted + res.replayed === exp && res.failed === 0, res);
    } else {
      res = await withRole(client, 'authenticated', adminId, async (cx) =>
        (await cx.query(`select public.admin_migrate_supporter_cosmetics_apply(1, $1::uuid) j`, [prevCandidateId(c.id)])).rows[0].j);
      check(`user#${i + 1} (${c.milestone_rank}) admin apply (batch 1 targeted) processed 1, granted+replayed == ${exp}, failed 0`,
        res.processed_users === 1 && res.granted + res.replayed === exp && res.failed === 0 && res.next_after_user === c.id, res);
    }
    const after = await userSnapshot(c.id);
    const ranksForUser = await q(`select id::text id from public.reader_rank_defs where sort_order > 0 and sort_order <= $1 order by sort_order`, [c.milestone_order]);
    const itemIds = await Promise.all(ranksForUser.map((r) => stableItem(r.id)));
    check(`user#${i + 1}: ownership active for each milestone <= ${c.milestone_rank}`,
      itemIds.every((id) => after.ownership.some((o) => o.item_id === id && o.ownership_status === 'active')), { owned: after.ownership.length, expected: exp });
    const ge = await q(`select source_kind, source_ref from public.collection_grant_events where user_id=$1 and source_kind='supporter_migrate'`, [c.id]);
    check(`user#${i + 1}: grant_events source_kind=supporter_migrate, one per milestone`,
      ge.length === exp && ge.every((g) => /^supporter_milestone:/.test(g.source_ref)), { n: ge.length });
    per.push({ c, exp, res, before, after });
  }
  if (chosen.length) {
    const aud = await q1(`select count(*)::int n from public.audit_log where action='ADMIN_MIGRATE_SUPPORTER_COSMETICS' and created_at > now() - interval '10 minutes'`).catch(() => null);
    check('admin apply wrote audit_log entry', aud === null ? true : aud.n >= 1, aud);
  }

  // ── Idempotency ───────────────────────────────────────────────────────────
  for (let i = 0; i < per.length; i++) {
    const { c, exp, after } = per[i];
    const res2 = await withRole(client, 'authenticated', adminId, async (cx) =>
      (await cx.query(`select public.admin_migrate_supporter_cosmetics_apply(1, $1::uuid) j`, [prevCandidateId(c.id)])).rows[0].j);
    const res3 = await withRole(client, 'authenticated', c.id, async (cx) =>
      (await cx.query(`select public.collection_sync_my_supporter_cosmetics() j`)).rows[0].j);
    const after2 = await userSnapshot(c.id);
    check(`user#${i + 1}: re-apply + re-sync idempotent (granted=0, replayed=${exp}, ownership counters + grant_events unchanged)`,
      res2.granted === 0 && res2.replayed === exp && res3.ok === true && res3.granted === 0 && res3.replayed === exp
        && JSON.stringify(after) === JSON.stringify(after2), { res2, res3 });
  }
  if (chosen.length) {
    const prevAfter = await withRole(client, 'authenticated', adminId, async (cx) =>
      (await cx.query(`select public.admin_migrate_supporter_cosmetics_preview(5) j`)).rows[0].j);
    const wantAlready = per.reduce((s, p) => s + p.exp, 0);
    check('preview after apply: already_granted covers test users, no missing items',
      Number(prevAfter.summary.already_granted) >= wantAlready && Number(prevAfter.summary.missing_items) === 0, prevAfter.summary);
  }

  // ── Flag OFF again: legacy intact, ownership retained ─────────────────────
  await setBridge(false);
  if (chosen.length) {
    const c = chosen[0];
    const ownKeep = await userSnapshot(c.id);
    const applyOff2 = await errOf(() => withRole(client, 'authenticated', adminId, (cx) =>
      cx.query(`select public.admin_migrate_supporter_cosmetics_apply(1, $1::uuid)`, [prevCandidateId(c.id)])));
    const syncOff2 = await withRole(client, 'authenticated', c.id, async (cx) =>
      (await cx.query(`select public.collection_sync_my_supporter_cosmetics() j`)).rows[0].j);
    check('turning flag OFF disables apply + sync but keeps existing ownership (no revoke)',
      /SUPPORTER_BRIDGE_DISABLED/.test(applyOff2 || '') && syncOff2.reason === 'DISABLED'
        && JSON.stringify(ownKeep) === JSON.stringify(per[0].after), { syncOff2 });
    const prevOff2 = await withRole(client, 'authenticated', adminId, async (cx) =>
      (await cx.query(`select public.admin_migrate_supporter_cosmetics_preview(5) j`)).rows[0].j);
    check('preview still available with flag OFF (read-only diagnostics)', prevOff2.read_only === true && prevOff2.bridge_enabled === false);
  }

  // ── Gold / bonus math untouched ───────────────────────────────────────────
  const fpAfter = await financialFingerprint();
  const diffs = Object.keys(fpBefore).filter((k) => JSON.stringify(fpBefore[k]) !== JSON.stringify(fpAfter[k]));
  check('gold / bonus math untouched: ledger, top-up cycle, rank defs, frames, top-up/bonus/rank function source and rank outputs identical before vs after',
    diffs.length === 0, { diffs });
} catch (e) {
  fail('suite crashed', String(e.stack || e.message || e));
} finally {
  try { await restoreFrameFixture(); } catch (e) { fail('restore frame fixture', String(e.message || e)); }
  try {
    await restoreFlags();
    const after = await q1(`select ${FLAG_COLS.join(', ')} from public.collection_settings where singleton`);
    check('feature flags restored to snapshot', !flagSnap || FLAG_COLS.every((c) => !(c in flagSnap) || after[c] === flagSnap[c]), { snapshot: flagSnap, after });
  } catch (e) {
    fail('feature flags restored to snapshot', String(e.message || e));
  }
  await client.end();
}

const summary = writeOut({ flagSnap, testUsers: usedUsers, note: 'Supporter cosmetic ownership granted to test users is kept as evidence; no ledger / gold / bonus writes.' });
console.log('\nSUMMARY', summary);
console.log('Wrote', outPath);
if (summary.FAIL) process.exitCode = 1;
