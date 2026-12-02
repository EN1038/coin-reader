import pg from 'pg';
const c = new pg.Client({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });
await c.connect();
for (const t of ['bookshelf', 'notifications', 'follows', 'work_follows']) {
  const r = await c.query(`select to_regclass('public.${t}') is not null as ok`);
  console.log(t, r.rows[0].ok);
}
const n = await c.query(`
  select column_name from information_schema.columns
  where table_schema='public' and table_name='notifications' order by 1
`);
console.log('notifications cols', n.rows.map((x) => x.column_name).join(','));
await c.end();
