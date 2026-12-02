import pg from 'pg';
const c = new pg.Client({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });
await c.connect();
const admin = await c.query(`select u.id::text, u.email from auth.users u join public.app_admins a on a.user_id=u.id where a.role='superadmin' limit 1`);
console.log('admin', admin.rows[0]);
const id = await c.query(`select * from auth.identities where user_id=$1::uuid`, [admin.rows[0].id]);
console.log(JSON.stringify(id.rows, null, 2));
await c.end();
