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
loadEnv(path.join(root, '.env'));

const c = new pg.Client({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });
await c.connect();
const user = (await c.query(`select id from public.profiles limit 1`)).rows[0];
const ins = await c.query(`
  insert into public.collection_job_outbox(kind, payload, status, next_run_at, claimed_at, claimed_by, attempts, dedupe_key)
  values (
    'evaluate_achievements',
    jsonb_build_object('user_id', $1::uuid, 'trigger', 'stale-verify'),
    'running',
    now() - interval '1 hour',
    now() - interval '20 minutes',
    'old-worker',
    2,
    'stale-verify-' || floor(extract(epoch from now()))::text
  )
  returning id::text
`, [user.id]);
const r = await c.query(`select public.collection_process_outbox(20,'stale-test') j`);
const after = await c.query(`select status, last_error from public.collection_job_outbox where id=$1::uuid`, [ins.rows[0].id]);
console.log(JSON.stringify({ inserted: ins.rows[0].id, process: r.rows[0].j, after: after.rows[0] }, null, 2));
await c.end();
