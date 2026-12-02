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
const u = process.env.DATABASE_URL || '';
try {
  const parsed = new URL(u);
  console.log('host=', parsed.hostname);
  console.log('port=', parsed.port || '(default)');
  console.log('db=', parsed.pathname);
  console.log('user=', parsed.username);
  console.log('hasSslMode=', /sslmode=/i.test(u));
} catch (e) {
  console.log('missing or invalid DATABASE_URL', Boolean(u), e.message);
}
