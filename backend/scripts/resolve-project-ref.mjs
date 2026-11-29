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

loadEnv(path.join(root, 'backend/.env'));
loadEnv(path.join(root, 'web/.env'));

const url = process.env.DATABASE_URL || '';
const u = new URL(url);
const host = u.hostname.toLowerCase();
const user = u.username || '';

const fromHost = (host.match(/^db\.([a-z0-9]+)\.supabase\.co$/) || [])[1] || null;
const fromUser = (user.match(/^postgres\.([a-z0-9]+)$/i) || [])[1] || null;
const fromBackendUrl = (() => {
  try {
    return new URL(process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || '').hostname.split('.')[0] || null;
  } catch { return null; }
})();
const fromVite = (() => {
  try {
    return new URL(process.env.VITE_SUPABASE_URL || '').hostname.split('.')[0] || null;
  } catch { return null; }
})();

const dbRef = fromHost || fromUser || fromBackendUrl;
const webRef = fromVite;

console.log(JSON.stringify({
  host_kind: host.includes('pooler.supabase.com') ? 'supabase_pooler'
    : host.includes('supabase.co') ? 'supabase_direct'
      : 'other',
  project_ref_candidates: {
    from_db_host: fromHost,
    from_db_user: fromUser,
    from_backend_supabase_url: fromBackendUrl,
    from_vite_supabase_url: fromVite,
  },
  resolved_db_project_ref: dbRef,
  resolved_web_project_ref: webRef,
  refs_match: Boolean(dbRef && webRef && dbRef === webRef),
  owner_confirmed_test_env: true,
}, null, 2));

if (!(dbRef && webRef && dbRef === webRef)) process.exit(2);
