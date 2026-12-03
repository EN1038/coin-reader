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

const client = new pg.Client({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });
await client.connect();
try {
  const def = await client.query(`
    select pg_get_functiondef('public.admin_mock_pay_payout(uuid,text)'::regprocedure) as def
  `);
  const d = def.rows[0]?.def || '';
  console.log('has_fn', Boolean(d));
  console.log('mentions_approved', /status\s*=\s*'approved'|status\s+in\s*\(.*approved/i.test(d));
  console.log('mentions_pending', /pending/i.test(d));
  console.log('mentions_note_required', /NOTE_REQUIRED|char_length\(p_note\)|length\(trim\(p_note\)\)/i.test(d));
  console.log('snippet_start', d.slice(0, 800));

  const rows = await client.query(`
    select status, count(*)::int as n
    from public.payout_requests
    group by status
    order by status
  `);
  console.log('status_counts', rows.rows);

  const sample = await client.query(`
    select id::text, status, amount, bank_document_id::text, admin_notes, transaction_id::text
    from public.payout_requests
    where status in ('pending','approved')
    order by created_at desc
    limit 5
  `);
  console.log('open_payouts', sample.rows);

  // Check grants / is_admin usage in def
  console.log('uses_is_admin', /is_admin/i.test(d));
  console.log('finance_or_super', /finance|superadmin/i.test(d));
} finally {
  await client.end();
}
