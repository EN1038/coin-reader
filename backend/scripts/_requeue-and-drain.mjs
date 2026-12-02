import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const dir = path.dirname(fileURLToPath(import.meta.url));
const c = new pg.Client({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false },
});
await c.connect();
try {
  const r = await c.query(`
    update public.collection_job_outbox
    set status = 'pending', next_run_at = now()
    where status = 'failed'
  `);
  console.log('requeued', r.rowCount);
} finally {
  await c.end();
}

for (let i = 0; i < 3; i += 1) {
  const out = spawnSync(process.execPath, ['collection-outbox-worker.mjs'], {
    cwd: dir,
    env: process.env,
    encoding: 'utf8',
  });
  console.log('worker', i + 1, out.stdout?.trim() || out.stderr?.trim());
  if (out.status !== 0) process.exitCode = out.status ?? 1;
}

const c2 = new pg.Client({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false },
});
await c2.connect();
try {
  const s = await c2.query(`
    select status, count(*)::int as n
    from public.collection_job_outbox
    group by 1 order by 1
  `);
  console.log('outbox', s.rows);
  const err = await c2.query(`
    select kind, status, attempts, left(coalesce(last_error,''), 120) as err
    from public.collection_job_outbox
    where status in ('failed','dead','pending')
    order by updated_at desc nulls last
    limit 8
  `);
  console.log('remaining', err.rows);
} finally {
  await c2.end();
}
