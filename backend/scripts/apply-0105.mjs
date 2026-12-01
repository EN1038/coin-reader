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

if (!process.env.DATABASE_URL) {
  console.error('DATABASE_URL missing (web/.env, web/.env.local, or backend/.env)');
  process.exit(1);
}

const client = new pg.Client({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });
await client.connect();
try {
  // Commit enum label before functions that reference it
  await client.query(`alter type public.transaction_kind add value if not exists 'gateway_topup'`);
  console.log('added transaction_kind.gateway_topup (if missing)');

  await client.query(fs.readFileSync(path.join(root, 'backend/migrations/0105_omise_promptpay_payments.sql'), 'utf8'));
  console.log('applied 0105_omise_promptpay_payments');
} catch (e) {
  console.error('APPLY_FAILED', e.message);
  process.exitCode = 1;
} finally {
  await client.end();
}
