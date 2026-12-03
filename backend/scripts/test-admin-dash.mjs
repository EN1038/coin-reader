import pg from "pg";

const client = new pg.Client({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false },
});
await client.connect();
try {
  // Bypass is_admin by evaluating series CTE logic inline
  const r = await client.query(`
    with today as (select (timezone('Asia/Bangkok', now()))::date as d),
    days as (
      select generate_series((select d from today) - 29, (select d from today), interval '1 day')::date as day
    ),
    wallet_days as (
      select
        (timezone('Asia/Bangkok', lt.created_at))::date as day,
        coalesce(sum(cl.amount) filter (
          where cl.amount > 0
            and lt.kind in ('admin_adjustment', 'mock_topup', 'check_in', 'referral_reward')
        ), 0)::numeric as topup,
        coalesce(sum(-cl.amount) filter (
          where cl.amount < 0
            and lt.kind in ('chapter_unlock', 'work_unlock', 'tip')
        ), 0)::numeric as gmv
      from public.coin_ledger cl
      join public.ledger_transactions lt on lt.id = cl.transaction_id
      where cl.account = 'wallet'
        and (timezone('Asia/Bangkok', lt.created_at))::date >= (select d from today) - 29
      group by 1
    )
    select
      (select coalesce(sum(amount),0) from public.coin_ledger where account='wallet') as gold,
      (select count(*) from days) as days,
      (select coalesce(sum(topup),0) from wallet_days) as topup_sum,
      (select coalesce(sum(gmv),0) from wallet_days) as gmv_sum,
      (select jsonb_agg(jsonb_build_object('day', day, 'topup', topup, 'gmv', gmv) order by day)
         from (
           select d.day, coalesce(w.topup,0) topup, coalesce(w.gmv,0) gmv
           from days d left join wallet_days w on w.day=d.day
         ) x) as sample
  `);
  const row = r.rows[0];
  console.log(JSON.stringify({
    gold: row.gold,
    days: row.days,
    topup_sum: row.topup_sum,
    gmv_sum: row.gmv_sum,
    last3: row.sample?.slice?.(-3) ?? row.sample,
  }, null, 2));
} catch (e) {
  console.error("ERR", e.message);
}
await client.end();
