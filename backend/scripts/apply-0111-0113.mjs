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
  console.error('DATABASE_URL missing');
  process.exit(1);
}
const files = [
  '0111_ensure_profile_birth_date.sql',
  '0112_replace_user_device_slot.sql',
  '0113_my_wallet_ledger.sql',
];
const client = new pg.Client({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });
await client.connect();
try {
  for (const f of files) {
    await client.query(fs.readFileSync(path.join(root, 'backend/migrations', f), 'utf8'));
    console.log('applied', f);
  }
} catch (e) {
  console.error('APPLY_FAILED', e.message);
  process.exitCode = 1;
} finally {
  await client.end();
}
