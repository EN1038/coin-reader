import pg from 'pg';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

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

const c = new pg.Client({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });
await c.connect();
for (const t of ['author_follows', 'bookshelf', 'works', 'collection_asset_validations']) {
  const r = await c.query('select to_regclass($1) r', [`public.${t}`]);
  console.log(t, r.rows[0].r);
}
const cols = await c.query(
  `select column_name from information_schema.columns where table_schema='public' and table_name='creator_reward_defs' order by 1`,
);
console.log('defs', cols.rows.map((x) => x.column_name).join(','));
const af = await c.query(
  `select column_name from information_schema.columns where table_schema='public' and table_name='author_follows' order by 1`,
);
console.log('author_follows', af.rows.map((x) => x.column_name).join(','));
await c.end();
