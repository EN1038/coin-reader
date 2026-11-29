/**
 * Outbox worker for Twilight Collection jobs.
 * Uses existing Supabase DB only (no paid external queue).
 *
 *   node backend/scripts/collection-outbox-worker.mjs
 *   node backend/scripts/collection-outbox-worker.mjs --loop --interval=10000
 *
 * pg_cron is NOT available on this test project — run via Node/PM2/OS scheduler.
 * Multiple instances are safe: collection_process_outbox claims with FOR UPDATE SKIP LOCKED.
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
loadEnv(path.join(root, '.env'));

const limit = Number(process.env.OUTBOX_LIMIT || 50);
const loop = process.argv.includes('--loop');
const interval = Number((process.argv.find((a) => a.startsWith('--interval=')) || '--interval=10000').split('=')[1]);

async function once() {
  const client = new pg.Client({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });
  await client.connect();
  try {
    // Set superadmin JWT claims so evaluate_* is_admin() checks pass,
    // but do NOT demote DB role (function execute is service_role/owner only).
    const admin = (await client.query(`select user_id::text id from public.app_admins where role='superadmin' limit 1`)).rows[0];
    if (!admin) throw new Error('NO_SUPERADMIN');
    await client.query('begin');
    await client.query(`select set_config('request.jwt.claim.sub', $1, true)`, [admin.id]);
    await client.query(`select set_config('request.jwt.claim.role', 'authenticated', true)`);
    const r = await client.query(`select public.collection_process_outbox($1::int, $2::text) j`, [limit, 'node-worker']);
    await client.query('commit');
    console.log(JSON.stringify(r.rows[0].j));
  } catch (e) {
    try { await client.query('rollback'); } catch { /* ignore */ }
    throw e;
  } finally {
    await client.end();
  }
}

if (loop) {
  console.log(JSON.stringify({ mode: 'loop', interval_ms: interval }));
  for (;;) {
    try { await once(); } catch (err) { console.error(JSON.stringify({ ok: false, error: String(err.message || err) })); }
    await new Promise((r) => setTimeout(r, interval));
  }
} else {
  await once();
}
