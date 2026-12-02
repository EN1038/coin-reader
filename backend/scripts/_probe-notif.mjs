import pg from 'pg';
const c = new pg.Client({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });
await c.connect();
console.log((await c.query(`select column_name, is_nullable, data_type from information_schema.columns where table_name='user_notifications' order by ordinal_position`)).rows);
const dead = await c.query(`select kind, status, last_error from public.collection_job_outbox where kind='notify_achievement' order by created_at desc limit 5`);
console.log('notify outbox', dead.rows);
await c.end();
