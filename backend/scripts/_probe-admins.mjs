import pg from 'pg';
const c = new pg.Client({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });
await c.connect();
const admins = await c.query(`select user_id::text, role from public.app_admins order by role, user_id`);
console.log('admins', admins.rows);
const one = admins.rows.find((r) => r.role === 'superadmin') || admins.rows[0];
if (one) {
  await c.query('begin');
  await c.query(`select set_config('request.jwt.claim.sub', $1, true)`, [one.user_id]);
  await c.query(`select set_config('request.jwt.claim.role', 'authenticated', true)`);
  await c.query(`set local role authenticated`);
  const check = await c.query(`select auth.uid()::text as uid, public.is_admin() as admin, public.is_admin('superadmin') as superadmin`);
  console.log('jwt check', check.rows[0]);
  await c.query('rollback');
}
await c.end();
