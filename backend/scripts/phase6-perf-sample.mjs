/**
 * Controlled performance samples on Test DB (EXPLAIN ANALYZE + timings).
 * Low load only — no soak that would burn plan quotas.
 */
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

const outPath = path.join(root, 'docs/twilight-phase1-screenshots/phase6-perf-sample.json');
const c = new pg.Client({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });
await c.connect();

const samples = [];
async function time(name, sql, params = []) {
  const t0 = Date.now();
  const r = await c.query(sql, params);
  const ms = Date.now() - t0;
  samples.push({ name, ms, rows: r.rowCount, plan_head: String(r.rows?.[0]?.['QUERY PLAN'] || r.rows?.[0]?.['query plan'] || '').slice(0, 120) });
  console.log(name, ms + 'ms');
}

const reader = (await c.query(`select id::text from public.profiles where status='active' order by created_at desc limit 1`)).rows[0];
const author = (await c.query(`select id::text, user_id::text from public.authors where status='approved' limit 1`)).rows[0];

await c.query('begin');
await c.query(`select set_config('request.jwt.claim.sub', $1, true)`, [reader.id]);
await c.query(`select set_config('request.jwt.claim.role', 'authenticated', true)`);
await c.query(`set local role authenticated`);

await time('reader_stats', `select public.collection_reader_stats($1::uuid,'all')`, [reader.id]);
await time('list_owned', `select public.collection_list_owned()`);
await time('list_events', `select public.collection_list_events(null,20,0)`);
await time('evaluate_achievements', `select public.collection_evaluate_user_achievements($1::uuid,'p6-perf',false)`, [reader.id]);
await time('evaluate_events', `select public.collection_evaluate_events_for_user($1::uuid,'p6-perf',null)`, [reader.id]);
await time('yearly_wrapped', `select public.collection_build_yearly_wrapped($1::uuid, 2026)`, [reader.id]);
await c.query('rollback');

await c.query('begin');
await c.query(`select set_config('request.jwt.claim.sub', $1, true)`, [author.user_id]);
await c.query(`select set_config('request.jwt.claim.role', 'authenticated', true)`);
await c.query(`set local role authenticated`);
await time('creator_stats', `select public.collection_creator_stats($1::uuid)`, [author.id]);
await c.query('rollback');

// Index usage samples (safe EXPLAIN)
const explains = [];
for (const [name, sql] of [
  ['idx_qualified_reads_user', `explain (analyze, buffers, format text) select count(*) from public.reader_qualified_reads where user_id=$1 and qualification_status='qualified'`],
  ['idx_outbox_pending', `explain (analyze, buffers, format text) select id from public.collection_job_outbox where status='pending' and next_run_at<=now() order by next_run_at limit 50`],
]) {
  const r = await c.query(sql, name.startsWith('idx_qualified') ? [reader.id] : []);
  explains.push({ name, plan: r.rows.map((x) => x['QUERY PLAN']).join('\n') });
}

await c.end();
const out = { samples, explains, note: 'Small test dataset; not production capacity. Asia/Bangkok wall clock local.', at: new Date().toISOString() };
fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, JSON.stringify(out, null, 2));
console.log('Wrote', outPath);
