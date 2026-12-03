import pg from 'pg';
const c = new pg.Client({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });
await c.connect();
const n = await c.query(`select column_name, data_type from information_schema.columns where table_name='user_notifications' order by ordinal_position`);
console.log(n.rows);
await c.end();
