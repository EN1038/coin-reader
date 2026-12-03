import pg from 'pg';
const c = new pg.Client({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });
await c.connect();
const t = await c.query(`
  select tgname, pg_get_triggerdef(oid) def
  from pg_trigger
  where tgrelid = 'public.collection_equipment'::regclass and not tgisinternal
`);
console.log(t.rows);
const kinds = await c.query(`
  select pg_get_constraintdef(oid) from pg_constraint
  where conrelid='public.collection_grant_events'::regclass and contype='c'
`);
console.log('grant checks', kinds.rows);
const ck = await c.query(`select unnest(enum_range(NULL::public.work_kind))::text`);
console.log('work_kind', ck.rows);
const ct = await c.query(`
  select column_name, data_type, udt_name from information_schema.columns
  where table_name='chapters' and column_name in ('content_type','pricing')
`);
console.log(ct.rows);
await c.end();
