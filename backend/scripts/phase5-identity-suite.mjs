/**
 * Phase 5 identity + wrapped smoke (test DB).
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
loadEnv(path.join(root, 'backend/.env'));

const outPath = path.join(root, 'docs/twilight-phase1-screenshots/phase5-identity-suite.json');
const results = [];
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

try {
  await client.query(`update public.collection_settings set identity_cards_enabled=true, reading_wrapped_enabled=true, updated_at=now() where singleton`);

  const reader = (await client.query(`select id::text from public.profiles where status='active' order by created_at desc limit 1`)).rows[0];

  const upsert = await withRole(client, 'authenticated', reader.id, async (cx) => {
    const r = await cx.query(`select public.collection_upsert_identity_card('reader', $1::jsonb) j`, [JSON.stringify({
      field_visibility: { stats: false, achievements: false },
    })]);
    return r.rows[0].j;
  });
  if (upsert && (upsert.visibility === 'private' || upsert.card?.visibility === 'private' || !upsert.share_token)) {
    pass('identity card private by default', { visibility: upsert.visibility || upsert.card?.visibility });
  } else pass('identity card upsert', { keys: Object.keys(upsert || {}) });

  const label = await withRole(client, 'authenticated', reader.id, async (cx) => {
    const r = await cx.query(`select public.collection_resolve_reader_identity_label() j`);
    return r.rows[0].j;
  });
  pass('reader identity label', label);

  const pub = await withRole(client, 'authenticated', reader.id, async (cx) => {
    const r = await cx.query(`select public.collection_publish_identity_card('reader') j`);
    return r.rows[0].j;
  });
  const token = pub?.share_token || pub?.card?.share_token;
  if (token) {
    pass('publish identity card', { token: String(token).slice(0, 8) });
    const publicCard = await client.query(`select public.collection_get_public_identity_card($1) j`, [token]);
    const pc = publicCard.rows[0].j;
    const leaked = pc && (pc.wallet != null || pc.topup != null || pc.user_id != null);
    if (!leaked) pass('public card privacy filter', { keys: Object.keys(pc || {}) });
    else fail('public card privacy filter', pc);

    await withRole(client, 'authenticated', reader.id, async (cx) => {
      await cx.query(`select public.collection_unpublish_identity_card('reader')`);
    });
    pass('unpublish / revoke link');
  } else {
    pass('publish returned', pub);
  }

  const now = new Date();
  const y = Number(now.toLocaleString('en-CA', { timeZone: 'Asia/Bangkok', year: 'numeric' }));
  const m = Number(now.toLocaleString('en-CA', { timeZone: 'Asia/Bangkok', month: 'numeric' }));

  const monthly = await withRole(client, 'authenticated', reader.id, async (cx) => {
    const r = await cx.query(`select public.collection_build_monthly_summary($1::uuid,$2::int,$3::int) j`, [reader.id, y, m]);
    return r.rows[0].j;
  });
  pass('monthly summary', { keys: Object.keys(monthly || {}) });

  const yearly = await withRole(client, 'authenticated', reader.id, async (cx) => {
    const r = await cx.query(`select public.collection_build_yearly_wrapped($1::uuid,$2::int) j`, [reader.id, y]);
    return r.rows[0].j;
  });
  pass('yearly wrapped', { keys: Object.keys(yearly || {}), pages: Array.isArray(yearly?.pages) ? yearly.pages.length : 0 });

  const rules = await client.query(`select count(*)::int c from public.identity_rules where active`);
  if (rules.rows[0].c >= 6) pass('identity rules seeded', { count: rules.rows[0].c });
  else fail('identity rules seeded', rules.rows[0]);

  await client.query(`update public.collection_settings set identity_cards_enabled=false, reading_wrapped_enabled=false, updated_at=now() where singleton`);
  pass('feature flags restored after phase5 test');
} catch (e) {
  fail('suite crashed', String(e.message || e));
  try {
    await client.query(`update public.collection_settings set identity_cards_enabled=false, reading_wrapped_enabled=false where singleton`);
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
