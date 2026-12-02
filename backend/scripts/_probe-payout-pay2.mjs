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

const payoutId = '27eae67c-a1fe-4fa4-b802-b0d533fbe120';
const client = new pg.Client({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });
await client.connect();
try {
  const mock = await client.query(`select mock_enabled from public.platform_settings limit 1`);
  console.log('platform_settings', mock.rows[0]);

  const p = await client.query(`
    select pr.*, a.status as author_status, a.user_id::text as author_user
    from public.payout_requests pr
    join public.authors a on a.id = pr.author_id
    where pr.id = $1
  `, [payoutId]);
  console.log('payout', p.rows[0]);

  const held = await client.query(`
    select id::text, status, title from public.works
    where author_id = $1 and status in ('suspended','takedown')
  `, [p.rows[0].author_id]);
  console.log('held_works', held.rows);

  const bal = await client.query(`
    select public.writer_available($1) as available
  `, [p.rows[0].author_id]);
  console.log('writer_available', bal.rows[0]);

  // Why UI might show bank_document_id.slice fail if null
  const list = await client.query(`
    select * from public.admin_list_payouts('all')
  `);
  console.log('admin_list', list.rows);

  // Check if superadmin can call as finance
  const admin = await client.query(`
    select a.user_id::text, a.role, u.email
    from public.app_admins a
    join auth.users u on u.id = a.user_id
    where a.role in ('superadmin','finance')
    order by a.role
  `);
  console.log('admins', admin.rows);

  // Simulate gate conditions without mutating
  const r = p.rows[0];
  const gates = {
    status_ok: r.status === 'approved',
    author_ok: r.author_status === 'approved',
    no_held: held.rows.length === 0,
    mock_ok: Boolean(mock.rows[0]?.mock_enabled),
    bank_doc: r.bank_document_id,
  };
  console.log('gates', gates);
} finally {
  await client.end();
}
