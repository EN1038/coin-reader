import pg from 'pg';
const c = new pg.Client({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });
await c.connect();
for (const t of ['ledger_transactions', 'coin_ledger', 'unlocks', 'work_purchases']) {
  const r = await c.query(
    `select column_name from information_schema.columns where table_schema='public' and table_name=$1 order by 1`,
    [t],
  );
  console.log(t, r.rows.map((x) => x.column_name).join(','));
}
const kinds = await c.query(`select enumlabel from pg_enum e join pg_type t on t.oid=e.enumtypid where t.typname='transaction_kind' order by enumsortorder`);
console.log('kinds', kinds.rows.map((r) => r.enumlabel).join(','));
await c.end();
