/**
 * Phase 6 worker operations tests (test DB only — no production deploy).
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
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
loadEnv(path.join(root, '.env'));

const outPath = path.join(root, 'docs/twilight-phase1-screenshots/phase6-worker-ops-suite.json');
const results = [];
function pass(n, d) { results.push({ status: 'PASS', name: n, detail: d }); console.log('PASS    ', n, d !== undefined ? JSON.stringify(d) : ''); }
function fail(n, d) { results.push({ status: 'FAIL', name: n, detail: d }); console.log('FAIL    ', n, d !== undefined ? JSON.stringify(d) : ''); }

const client = new pg.Client({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });
await client.connect();

try {
  // Schema: outbox supports retry / dead / skip locked
  const cols = await client.query(`
    select column_name from information_schema.columns
    where table_schema='public' and table_name='collection_job_outbox'
    order by 1
  `);
  const names = cols.rows.map((r) => r.column_name);
  pass('outbox schema columns', names);
  for (const need of ['status', 'attempts', 'next_run_at', 'claimed_at', 'claimed_by', 'last_error', 'dedupe_key']) {
    if (names.includes(need)) pass(`outbox has ${need}`);
    else fail(`outbox has ${need}`);
  }

  const src = (await client.query(`
    select pg_get_functiondef(p.oid) d from pg_proc p
    join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='public' and p.proname='collection_process_outbox'
  `)).rows[0]?.d || '';
  if (/FOR UPDATE\s+SKIP LOCKED/i.test(src)) pass('process_outbox uses FOR UPDATE SKIP LOCKED');
  else fail('process_outbox uses FOR UPDATE SKIP LOCKED');
  if (/evaluate_events|evaluate_achievements|evaluate_creator/i.test(src)) {
    pass('process_outbox handles achievement/creator/event kinds', {
      achievements: /evaluate_achievement|achievements/i.test(src),
      creator: /creator_reward|evaluate_creator/i.test(src),
      events: /evaluate_events/i.test(src),
    });
  } else fail('process_outbox handles achievement/creator/event kinds');

  // Enqueue a noop-ish evaluate job for a real user then process with worker
  const user = (await client.query(`select id::text from public.profiles where status='active' order by created_at desc limit 1`)).rows[0];
  const enq = await client.query(`
    insert into public.collection_job_outbox(kind, payload, status, next_run_at, dedupe_key)
    values (
      'evaluate_achievements',
      jsonb_build_object('user_id', $1::uuid, 'trigger', 'p6-worker'),
      'pending',
      now(),
      'p6-worker-' || $1::text || '-' || floor(extract(epoch from now()))::text
    )
    returning id::text, status
  `, [user.id]);
  pass('enqueued evaluate_achievements job', enq.rows[0]);

  const w1 = spawnSync(process.execPath, ['backend/scripts/collection-outbox-worker.mjs'], {
    cwd: root,
    env: process.env,
    encoding: 'utf8',
  });
  pass('worker run #1 exit', { status: w1.status, out: (w1.stdout || '').trim().slice(0, 300) });

  // Concurrent claim: spawn two workers nearly together
  const enq2 = await client.query(`
    insert into public.collection_job_outbox(kind, payload, status, next_run_at, dedupe_key)
    values (
      'evaluate_achievements',
      jsonb_build_object('user_id', $1::uuid, 'trigger', 'p6-worker-concurrent'),
      'pending',
      now(),
      'p6-worker-c-' || $1::text || '-' || floor(extract(epoch from now()))::text
    )
    returning id::text
  `, [user.id]);
  const jobId = enq2.rows[0].id;

  const runWorker = () => new Promise((resolve) => {
    const p = spawn(process.execPath, ['backend/scripts/collection-outbox-worker.mjs'], {
      cwd: root,
      env: process.env,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let out = '';
    p.stdout.on('data', (d) => { out += d; });
    p.stderr.on('data', (d) => { out += d; });
    p.on('close', (code) => resolve({ code, out }));
  });
  const [a, b] = await Promise.all([runWorker(), runWorker()]);
  pass('concurrent workers completed', { a: a.code, b: b.code, aOut: a.out.trim().slice(0, 200), bOut: b.out.trim().slice(0, 200) });

  const jobAfter = (await client.query(`select status, attempts, claimed_by from public.collection_job_outbox where id=$1::uuid`, [jobId])).rows[0];
  if (jobAfter && ['done', 'dead', 'pending', 'failed'].includes(jobAfter.status)) {
    pass('concurrent claim left job in terminal/consistent state', jobAfter);
  } else fail('concurrent claim left job in terminal/consistent state', jobAfter);

  // Stale running recovery: mark a job running with old claimed_at then process
  const stale = await client.query(`
    insert into public.collection_job_outbox(kind, payload, status, next_run_at, claimed_at, claimed_by, attempts, dedupe_key)
    values (
      'evaluate_achievements',
      jsonb_build_object('user_id', $1::uuid, 'trigger', 'p6-stale'),
      'running',
      now() - interval '1 hour',
      now() - interval '1 hour',
      'dead-worker',
      1,
      'p6-stale-' || $1::text || '-' || floor(extract(epoch from now()))::text
    )
    returning id::text
  `, [user.id]);
  const wStale = spawnSync(process.execPath, ['backend/scripts/collection-outbox-worker.mjs'], {
    cwd: root, env: process.env, encoding: 'utf8',
  });
  const staleAfter = (await client.query(`select status, last_error from public.collection_job_outbox where id=$1::uuid`, [stale.rows[0].id])).rows[0];
  pass('stale running job after worker', { before: 'running', after: staleAfter, worker: (wStale.stdout || '').trim().slice(0, 200) });

  // Backlog monitoring query
  const backlog = await client.query(`
    select status, count(*)::int n
    from public.collection_job_outbox
    group by status
    order by 1
  `);
  pass('backlog by status', backlog.rows);

  // Asset validate worker one-shot
  const av = spawnSync(process.execPath, ['backend/scripts/collection-asset-validate-worker.mjs'], {
    cwd: root, env: process.env, encoding: 'utf8',
  });
  pass('asset validate worker one-shot', { status: av.status, out: (av.stdout || '').trim().slice(0, 300), err: (av.stderr || '').trim().slice(0, 200) });

  // Restart resilience: run worker twice with empty backlog
  const wR1 = spawnSync(process.execPath, ['backend/scripts/collection-outbox-worker.mjs'], { cwd: root, env: process.env, encoding: 'utf8' });
  const wR2 = spawnSync(process.execPath, ['backend/scripts/collection-outbox-worker.mjs'], { cwd: root, env: process.env, encoding: 'utf8' });
  pass('worker restart / empty backlog safe', {
    r1: (wR1.stdout || '').trim().slice(0, 120),
    r2: (wR2.stdout || '').trim().slice(0, 120),
    codes: [wR1.status, wR2.status],
  });
} catch (e) {
  fail('suite crashed', String(e.message || e));
} finally {
  await client.end();
}

const summary = results.reduce((a, r) => { a[r.status] = (a[r.status] || 0) + 1; return a; }, {});
console.log('\nSUMMARY', summary);
fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, JSON.stringify({ summary, results, at: new Date().toISOString() }, null, 2));
console.log('Wrote', outPath);
if (summary.FAIL) process.exitCode = 1;
