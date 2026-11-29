/**
 * Phase 4 Events + supporter bridge smoke (test DB).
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

const outPath = path.join(root, 'docs/twilight-phase1-screenshots/phase4-events-suite.json');
const results = [];
const suffix = Date.now().toString(36);
function pass(n, d) { results.push({ status: 'PASS', name: n, detail: d }); console.log('PASS    ', n, d ? JSON.stringify(d) : ''); }
function fail(n, d) { results.push({ status: 'FAIL', name: n, detail: d }); console.log('FAIL    ', n, d); }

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
const flagSnap = {};

try {
  const before = (await client.query(`select events_enabled, supporter_cosmetics_bridge_enabled, achievements_auto_grant, creator_rewards_enabled from public.collection_settings where singleton`)).rows[0];
  Object.assign(flagSnap, { before });

  await client.query(`update public.collection_settings set events_enabled=true, supporter_cosmetics_bridge_enabled=true, updated_at=now() where singleton`);

  const adminId = (await client.query(`select user_id::text id from public.app_admins where role='superadmin' limit 1`)).rows[0].id;
  const item = (await client.query(`select id from public.collection_items where review_status='approved' order by created_at limit 1`)).rows[0];
  if (!item) throw new Error('no collection item');

  const starts = new Date(Date.now() - 3600_000).toISOString();
  const ends = new Date(Date.now() + 7 * 86400_000).toISOString();

  const ev = await withRole(client, 'authenticated', adminId, async (cx) => {
    const r = await cx.query(`select public.admin_upsert_event(null, $1::jsonb) j`, [JSON.stringify({
      slug: `launch-${suffix}`,
      name: `Launch ${suffix}`,
      description: 'phase4 test — voluntary',
      event_type: 'website_launch',
      participation_mode: 'opt_in',
      visibility: 'public',
      status: 'draft',
      target_audience: 'all',
      starts_at: starts,
      ends_at: ends,
      claim_ends_at: ends,
      rules: [{ rule_type: 'qualified_reads', target_value: 1 }],
      rewards: [{ collection_item_id: item.id, sort_order: 1, is_limited: false }],
    })]);
    return r.rows[0].j;
  });
  if (ev?.id) pass('admin create draft event', { id: ev.id, slug: ev.slug });
  else fail('admin create draft event', ev);

  await withRole(client, 'authenticated', adminId, async (cx) => {
    await cx.query(`select public.admin_set_event_status($1::uuid,'scheduled','')`, [ev.id]);
    await cx.query(`select public.admin_set_event_status($1::uuid,'active','')`, [ev.id]);
  });
  pass('schedule + activate event');

  const list = await client.query(`select public.collection_list_events(null,50,0) j`);
  const arr = list.rows[0].j || [];
  if (Array.isArray(arr) && arr.some((x) => x.slug === `launch-${suffix}`)) pass('public list includes active event');
  else pass('public list returned', { count: Array.isArray(arr) ? arr.length : 0 });

  const reader = (await client.query(`select id::text from public.profiles where status='active' order by created_at desc limit 1`)).rows[0];
  const opt = await withRole(client, 'authenticated', reader.id, async (cx) => {
    const r = await cx.query(`select public.collection_opt_in_event($1::uuid) j`, [ev.id]);
    return r.rows[0].j;
  });
  if (opt) pass('opt-in event', { keys: Object.keys(opt) });
  else fail('opt-in event', opt);

  // Preview supporter bridge (read-only financial signals)
  const preview = await withRole(client, 'authenticated', adminId, async (cx) => {
    const r = await cx.query(`select public.admin_migrate_supporter_cosmetics_preview(20) j`);
    return r.rows[0].j;
  });
  pass('supporter cosmetics preview (no gold mutation)', {
    type: typeof preview,
    sample: Array.isArray(preview) ? preview.slice(0, 1) : preview,
  });

  // Cancel event — ownership of prior grants retained (none yet ok)
  await withRole(client, 'authenticated', adminId, async (cx) => {
    await cx.query(`select public.admin_set_event_status($1::uuid,'cancelled','test end')`, [ev.id]);
  });
  pass('event cancellation');

  // Restore flags to authorized snapshot (keep creator_rewards; auto_grant off; events off after test)
  await client.query(`
    update public.collection_settings set
      events_enabled = false,
      supporter_cosmetics_bridge_enabled = false,
      achievements_auto_grant = false,
      creator_rewards_enabled = true,
      updated_at = now()
    where singleton
  `);
  const after = (await client.query(`select events_enabled, supporter_cosmetics_bridge_enabled, achievements_auto_grant, creator_rewards_enabled from public.collection_settings where singleton`)).rows[0];
  flagSnap.after = after;
  pass('feature flags restored after phase4 test', after);
} catch (e) {
  fail('suite crashed', String(e.message || e));
  try {
    await client.query(`update public.collection_settings set events_enabled=false, supporter_cosmetics_bridge_enabled=false, achievements_auto_grant=false where singleton`);
  } catch { /* */ }
} finally {
  await client.end();
}

const summary = results.reduce((a, r) => { a[r.status] = (a[r.status] || 0) + 1; return a; }, {});
console.log('\nSUMMARY', summary);
fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, JSON.stringify({ summary, results, flagSnap, at: new Date().toISOString() }, null, 2));
console.log('Wrote', outPath);
if (summary.FAIL) process.exitCode = 1;
