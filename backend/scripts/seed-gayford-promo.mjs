import pg from 'pg';

if (!process.env.DATABASE_URL) {
  console.error('DATABASE_URL missing');
  process.exit(1);
}

const client = new pg.Client({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false },
});
await client.connect();

const fns = await client.query(`
  select proname from pg_proc
  where proname in (
    'admin_upsert_gold_promo_code',
    'admin_list_gold_promo_codes',
    'redeem_gold_promo_code'
  )
  order by 1
`);
console.log('fns', fns.rows.map((r) => r.proname));

await client.query(`
  insert into public.gold_promo_codes(code, label, gold_per_redeem, total_gold_limit, active)
  select 'GAYFORD', 'ตัวอย่าง GayFord', 4, 100, true
  where not exists (
    select 1 from public.gold_promo_codes where upper(trim(code)) = 'GAYFORD'
  )
`);

const list = await client.query(`
  select code, gold_per_redeem, total_gold_limit, gold_redeemed, active
  from public.gold_promo_codes
  order by code
`);
console.log(list.rows);
await client.end();
