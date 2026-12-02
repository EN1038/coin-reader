import pg from 'pg';
const c = new pg.Client({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });
await c.connect();
for (const t of ['reading_progress', 'chapter_pages', 'chapter_contents', 'works']) {
  const r = await c.query(
    `select column_name from information_schema.columns where table_schema='public' and table_name=$1 order by ordinal_position`,
    [t],
  );
  console.log(t, r.rows.map((x) => x.column_name).join(','));
}
const cons = await c.query(`
  select conname, pg_get_constraintdef(oid) from pg_constraint
  where conrelid='public.reading_progress'::regclass
`);
console.log('reading_progress constraints', cons.rows);
await c.end();
