import pg from 'pg';
const c = new pg.Client({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });
await c.connect();
for (const t of ['coin_packs', 'chapters']) {
  const r = await c.query(
    `select column_name from information_schema.columns where table_schema='public' and table_name=$1 order by ordinal_position`,
    [t],
  );
  console.log(t, r.rows.map((x) => x.column_name).join(','));
}
const packs = await c.query(`select * from public.coin_packs limit 1`);
console.log('pack sample keys', Object.keys(packs.rows[0] || {}));
const legacy = await c.query(`select slug,id from public.collection_items where slug like 'legacy%'`);
console.log('legacy', legacy.rows);
await c.end();
