import pg from 'pg';
const c = new pg.Client({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });
await c.connect();
const r = await c.query(`
  select id, kind, status, attempts, left(coalesce(last_error,''), 240) as err, payload
  from public.collection_job_outbox
  where status in ('failed','pending','dead')
  order by updated_at desc nulls last, created_at desc
  limit 15
`);
console.log(JSON.stringify(r.rows, null, 2));
await c.end();
