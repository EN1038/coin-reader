import pg from 'pg';

const c = new pg.Client({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false },
});
await c.connect();
try {
  const admin = (await c.query(`
    select user_id::text as id
    from public.app_admins
    where role = 'superadmin'
    limit 1
  `)).rows[0];
  if (!admin) throw new Error('NO_SUPERADMIN');

  await c.query(`
    update public.collection_job_outbox
    set status = 'pending', next_run_at = now()
    where status = 'failed'
  `);

  await c.query('begin');
  // Keep DB owner/service privileges (function is grant service_role only),
  // but set JWT claims so auth.uid()/is_admin() pass inside evaluate_*.
  await c.query(`select set_config('request.jwt.claim.sub', $1, true)`, [admin.id]);
  await c.query(`select set_config('request.jwt.claim.role', 'authenticated', true)`);

  const check = await c.query(`
    select auth.uid()::text as uid,
           public.is_admin() as admin,
           public.is_admin('superadmin') as superadmin
  `);
  console.log('auth', check.rows[0]);

  const r1 = await c.query(`select public.collection_process_outbox(100, 'admin-drain') as j`);
  console.log('drain1', r1.rows[0].j);
  const r2 = await c.query(`select public.collection_process_outbox(100, 'admin-drain') as j`);
  console.log('drain2', r2.rows[0].j);
  await c.query('commit');

  const s = await c.query(`
    select status, count(*)::int as n
    from public.collection_job_outbox
    group by 1 order by 1
  `);
  console.log('outbox', s.rows);
} catch (e) {
  try { await c.query('rollback'); } catch { /* ignore */ }
  console.error('FAILED', e.message);
  process.exitCode = 1;
} finally {
  await c.end();
}
