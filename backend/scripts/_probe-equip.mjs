import pg from 'pg';
const c = new pg.Client({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });
await c.connect();
const fns = await c.query(`
  select p.proname, pg_get_function_identity_arguments(p.oid) args
  from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where n.nspname='public' and p.proname ilike '%collection%'
  order by 1
`);
console.log(fns.rows.map((r) => `${r.proname}(${r.args})`).join('\n'));
await c.end();
