import pg from 'pg';

const client = new pg.Client({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false },
});
await client.connect();
try {
  const kinds = await client.query(`
    select kind, count(*)::int as n
    from public.collection_job_outbox
    group by 1
    order by 1
  `);
  console.log('kinds', kinds.rows);

  const cons = await client.query(`
    select conname, pg_get_constraintdef(oid) as def
    from pg_constraint
    where conrelid = 'public.collection_job_outbox'::regclass
      and contype = 'c'
  `);
  console.log('checks', cons.rows);
} finally {
  await client.end();
}
