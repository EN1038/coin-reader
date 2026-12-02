import pg from 'pg';
const c = new pg.Client({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });
await c.connect();
const r = await c.query(`
  select table_name from information_schema.tables
  where table_schema='public' and (table_name ilike '%notif%' or table_name ilike '%inbox%' or table_name ilike '%alert%')
  order by 1
`);
console.log(r.rows);
const bs = await c.query(`select column_name from information_schema.columns where table_name='bookshelf' order by 1`);
console.log('bookshelf', bs.rows.map((x) => x.column_name).join(','));
await c.end();
