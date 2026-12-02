import pg from 'pg';
const c = new pg.Client({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });
await c.connect();
const cols = await c.query(`select column_name from information_schema.columns where table_schema='auth' and table_name='identities' order by 1`);
console.log('identities cols', cols.rows.map((r) => r.column_name).join(','));
const recent = await c.query(`select id::text, email from auth.users where email like 'phase1.reader%' order by created_at desc limit 3`);
console.log('recent users', recent.rows);
for (const u of recent.rows) {
  const id = await c.query(`select id, provider from auth.identities where user_id=$1::uuid`, [u.id]);
  console.log(u.email, 'identities', id.rows);
}
await c.end();
