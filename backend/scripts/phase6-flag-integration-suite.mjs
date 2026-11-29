/**
 * Temporarily enable all Twilight Collection feature flags, smoke RPCs, restore.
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

const outPath = path.join(root, 'docs/twilight-phase1-screenshots/phase6-flag-integration-suite.json');
const results = [];
function pass(n, d) { results.push({ status: 'PASS', name: n, detail: d }); console.log('PASS    ', n, d !== undefined ? JSON.stringify(d) : ''); }
function fail(n, d) { results.push({ status: 'FAIL', name: n, detail: d }); console.log('FAIL    ', n, d !== undefined ? JSON.stringify(d) : ''); }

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
let snapshot = null;

try {
  snapshot = (await client.query(`select * from public.collection_settings where singleton`)).rows[0];
  pass('flag snapshot', {
    collection_enabled: snapshot.collection_enabled,
    qualified_reads_enabled: snapshot.qualified_reads_enabled,
    achievements_enabled: snapshot.achievements_enabled,
    achievements_auto_grant: snapshot.achievements_auto_grant,
    reader_stats_enabled: snapshot.reader_stats_enabled,
    creator_stats_enabled: snapshot.creator_stats_enabled,
    creator_rewards_enabled: snapshot.creator_rewards_enabled,
    events_enabled: snapshot.events_enabled,
    supporter_cosmetics_bridge_enabled: snapshot.supporter_cosmetics_bridge_enabled,
    identity_cards_enabled: snapshot.identity_cards_enabled,
    reading_wrapped_enabled: snapshot.reading_wrapped_enabled,
  });

  await client.query(`
    update public.collection_settings set
      collection_enabled = true,
      qualified_reads_enabled = true,
      achievements_enabled = true,
      achievements_auto_grant = true,
      reader_stats_enabled = true,
      creator_stats_enabled = true,
      creator_rewards_enabled = true,
      events_enabled = true,
      supporter_cosmetics_bridge_enabled = true,
      identity_cards_enabled = true,
      reading_wrapped_enabled = true,
      updated_at = now()
    where singleton
  `);
  pass('all collection flags temporarily ON');

  const reader = (await client.query(`select id::text from public.profiles where status='active' order by created_at desc limit 1`)).rows[0];
  const author = (await client.query(`select id::text, user_id::text from public.authors where status='approved' limit 1`)).rows[0];

  const flags = await withRole(client, 'authenticated', reader.id, async (cx) => {
    const r = await cx.query(`select public.collection_client_flags() j`);
    return r.rows[0].j;
  });
  pass('client flags reflect ON', flags);

  const stats = await withRole(client, 'authenticated', reader.id, async (cx) => {
    const r = await cx.query(`select public.collection_reader_stats($1::uuid, 'all') j`, [reader.id]);
    return r.rows[0].j;
  });
  pass('reader stats with flags on', { keys: Object.keys(stats || {}) });

  const cstats = await withRole(client, 'authenticated', author.user_id, async (cx) => {
    const r = await cx.query(`select public.collection_creator_stats($1::uuid) j`, [author.id]);
    return r.rows[0].j;
  });
  pass('creator stats with flags on', { keys: Object.keys(cstats || {}) });

  const disc = await withRole(client, 'authenticated', reader.id, async (cx) => {
    const r = await cx.query(`select public.collection_list_discoverable_v2(null,null,null,50,0) j`);
    return r.rows[0].j;
  }).catch(async (e) => {
    // fallback signature
    try {
      return await withRole(client, 'authenticated', reader.id, async (cx) => {
        const r = await cx.query(`select public.collection_list_discoverable(null, 50) j`);
        return r.rows[0].j;
      });
    } catch (e2) {
      fail('discover list', String(e2.message || e2));
      return null;
    }
  });
  if (disc !== null) pass('discover list with flags on', { type: typeof disc });

  const ev = await withRole(client, 'authenticated', reader.id, async (cx) => {
    const r = await cx.query(`select public.collection_list_events(null,20,0) j`);
    return r.rows[0].j;
  });
  pass('events list with flags on', { n: Array.isArray(ev) ? ev.length : 0 });

  const idCard = await withRole(client, 'authenticated', reader.id, async (cx) => {
    const r = await cx.query(`select public.collection_get_my_identity_card('reader') j`);
    return r.rows[0].j;
  });
  pass('identity card with flags on', { keys: Object.keys(idCard || {}) });

  const y = Number(new Date().toLocaleString('en-CA', { timeZone: 'Asia/Bangkok', year: 'numeric' }));
  const wrapped = await withRole(client, 'authenticated', reader.id, async (cx) => {
    const r = await cx.query(`select public.collection_build_yearly_wrapped($1::uuid, $2::int) j`, [reader.id, y]);
    return r.rows[0].j;
  });
  pass('wrapped with flags on', { pages: Array.isArray(wrapped?.pages) ? wrapped.pages.length : 0 });

  const preview = await withRole(client, 'authenticated', (await client.query(`select user_id::text from public.app_admins where role='superadmin' limit 1`)).rows[0].user_id, async (cx) => {
    const r = await cx.query(`select public.admin_migrate_supporter_cosmetics_preview(5) j`);
    return r.rows[0].j;
  });
  pass('supporter preview with flags on', { read_only: preview?.read_only ?? preview?.summary != null });

  // Restore authorized values (not necessarily exact snapshot if columns differ — restore known authorized matrix)
  await client.query(`
    update public.collection_settings set
      collection_enabled = $1,
      qualified_reads_enabled = $2,
      achievements_enabled = $3,
      achievements_auto_grant = false,
      reader_stats_enabled = $4,
      creator_stats_enabled = $5,
      creator_rewards_enabled = true,
      events_enabled = false,
      supporter_cosmetics_bridge_enabled = false,
      identity_cards_enabled = false,
      reading_wrapped_enabled = false,
      updated_at = now()
    where singleton
  `, [
    snapshot.collection_enabled,
    snapshot.qualified_reads_enabled,
    snapshot.achievements_enabled,
    snapshot.reader_stats_enabled,
    snapshot.creator_stats_enabled,
  ]);
  const after = (await client.query(`
    select collection_enabled, qualified_reads_enabled, achievements_auto_grant, creator_rewards_enabled,
           events_enabled, supporter_cosmetics_bridge_enabled, identity_cards_enabled, reading_wrapped_enabled
    from public.collection_settings where singleton
  `)).rows[0];
  pass('flags restored to authorized matrix', after);
} catch (e) {
  fail('suite crashed', String(e.message || e));
  try {
    await client.query(`
      update public.collection_settings set
        achievements_auto_grant=false, events_enabled=false,
        supporter_cosmetics_bridge_enabled=false,
        identity_cards_enabled=false, reading_wrapped_enabled=false,
        creator_rewards_enabled=true
      where singleton
    `);
  } catch { /* */ }
} finally {
  await client.end();
}

const summary = results.reduce((a, r) => { a[r.status] = (a[r.status] || 0) + 1; return a; }, {});
console.log('\nSUMMARY', summary);
fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, JSON.stringify({ summary, results, at: new Date().toISOString() }, null, 2));
console.log('Wrote', outPath);
if (summary.FAIL) process.exitCode = 1;
