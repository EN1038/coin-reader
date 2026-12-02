import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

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

const url = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL;
const anon = process.env.VITE_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY;
if (!url || !anon) {
  console.error('missing supabase url/anon');
  process.exit(1);
}

const email = (process.env.PROBE_EMAIL || 'admin@admin.com').trim();
const candidates = [
  process.env.ADMIN_PASSWORD,
  process.env.PHASE1_ADMIN_PASSWORD,
  'admin123',
  'TwilightPhase1!',
  'Admin123',
  'admin@admin.com',
].filter(Boolean);

const unique = [...new Set(candidates)];
for (const password of unique) {
  const res = await fetch(`${url}/auth/v1/token?grant_type=password`, {
    method: 'POST',
    headers: {
      apikey: anon,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ email, password }),
  });
  const body = await res.json().catch(() => ({}));
  const label = password.length <= 4 ? '****' : `${password.slice(0, 2)}…${password.slice(-2)} (len=${password.length})`;
  if (res.ok && body.access_token) {
    console.log('OK', label);
    process.exit(0);
  }
  console.log('FAIL', label, res.status, body.error_code || body.error || body.msg || body.message || '');
}
console.log('NONE_MATCHED');
process.exit(2);
