import pg from 'pg';
const c = new pg.Client({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });
await c.connect();
const cols = await c.query(`
  select column_name from information_schema.columns
  where table_schema='public' and table_name='collection_settings' order by 1`);
console.log('settings', cols.rows.map((x) => x.column_name).join(','));
const flags = await c.query(`select * from public.collection_settings where singleton`);
console.log('flags', flags.rows[0]);
const fns = await c.query(`
  select p.proname from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where n.nspname='public' and (proname like 'collection_%' or proname like 'admin_%achievement%')
  order by 1`);
console.log('fns\n' + fns.rows.map((x) => x.proname).join('\n'));
const checks = await c.query(`
  select pg_get_constraintdef(oid) from pg_constraint
  where conrelid='public.achievement_defs'::regclass and contype='c'`);
console.log('achievement checks', checks.rows);
await c.end();
