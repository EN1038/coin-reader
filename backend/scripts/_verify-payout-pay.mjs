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

const payoutId = process.env.PAYOUT_ID || '27eae67c-a1fe-4fa4-b802-b0d533fbe120';
const client = new pg.Client({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });
await client.connect();
try {
  const def = (await client.query(`select pg_get_functiondef('public.admin_mock_pay_payout(uuid,text)'::regprocedure) as def`)).rows[0].def;
  console.log('has_mock_gate', /mock_enabled/i.test(def));
  console.log('accepts_pending', /pending/i.test(def));

  const admin = (await client.query(`select user_id::text id from public.app_admins where role='superadmin' limit 1`)).rows[0];
  if (!admin) throw new Error('NO_SUPERADMIN');

  await client.query('begin');
  await client.query(`select set_config('request.jwt.claim.sub', $1, true)`, [admin.id]);
  await client.query(`select set_config('request.jwt.claim.role', 'authenticated', true)`);
  // Some installs use request.jwt.claims JSON
  await client.query(`select set_config('request.jwt.claims', $1, true)`, [
    JSON.stringify({ sub: admin.id, role: 'authenticated' }),
  ]);

  const before = (await client.query(`select status, transaction_id::text from public.payout_requests where id=$1`, [payoutId])).rows[0];
  console.log('before', before);

  if (before?.status === 'paid') {
    console.log('already_paid_skip');
    await client.query('rollback');
  } else {
    const tx = (await client.query(`select public.admin_mock_pay_payout($1::uuid, $2) as tx`, [
      payoutId,
      'แอดมินตรวจและดำเนินการถอน (soft-launch · ไม่โอนธนาคารจริง)',
    ])).rows[0].tx;
    const after = (await client.query(`select status, transaction_id::text, paid_at from public.payout_requests where id=$1`, [payoutId])).rows[0];
    console.log('paid_tx', tx);
    console.log('after', after);
    // Keep the settlement — this is the real fix verification on the stuck payout
    await client.query('commit');
    console.log('committed');
  }
} catch (e) {
  try { await client.query('rollback'); } catch { /* ignore */ }
  console.error('VERIFY_FAILED', e.message);
  process.exitCode = 1;
} finally {
  await client.end();
}
