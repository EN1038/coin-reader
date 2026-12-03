import pg from 'pg';

const client = new pg.Client({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });
await client.connect();
await client.query('reset role');
const admin = (await client.query(`select user_id::text from public.app_admins where role='superadmin' limit 1`)).rows[0].user_id;
await client.query(`select set_config('request.jwt.claim.sub', $1, false)`, [admin]);
await client.query(`select set_config('request.jwt.claim.role', 'authenticated', false)`);
await client.query(`set role authenticated`);

const upsert = await client.query(`select public.admin_upsert_achievement(null, $1::jsonb) j`, [JSON.stringify({
  code: 'first-read-p2',
  title: 'อ่านตอนแรก',
  description: 'Phase2 seed',
  rule_kind: 'first_qualified_read',
  audience: 'reader',
})]);
console.log('upsert', upsert.rows[0].j.id, upsert.rows[0].j.code);

const stats = await client.query(`select public.collection_reader_stats() j`);
console.log('stats', {
  unique_chapters: stats.rows[0].j.unique_chapters,
  unique_works: stats.rows[0].j.unique_works,
  verified: stats.rows[0].j.verified,
});

const flags = await client.query(`select public.collection_client_flags() j`);
console.log('flags', flags.rows[0].j);

const list = await client.query(`select * from public.admin_list_achievements(null, 10, 0)`);
console.log('achievements', list.rowCount);

await client.end();
console.log('phase2 smoke OK');
