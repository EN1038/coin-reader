import pg from 'pg';
const c = new pg.Client({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });
await c.connect();
const r = await c.query(`
  select tablename from pg_tables
  where schemaname='public'
    and (tablename like '%unlock%' or tablename like '%purchase%' or tablename like '%coin%'
         or tablename like '%follow%' or tablename like '%wallet%')
  order by 1`);
console.log(r.rows.map((x) => x.tablename).join('\n'));
await c.end();
