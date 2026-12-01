-- Admin dashboard: real Omise top-up THB + commission series (day 90d / month 12m).

begin;

create or replace function public.admin_dashboard_stats()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  today date := (timezone('Asia/Bangkok', now()))::date;
  gold_liability numeric;
  diamond_outstanding numeric;
  topup_today numeric;
  gmv_today numeric;
  works_published int;
  works_total int;
  chapters_published int;
  views_total bigint;
  categories_active int;
  authors_pending int;
  payouts_pending int;
  reports_open int;
  takedowns_open int;
  recent jsonb;
  top_works jsonb;
  series_30d jsonb;
  series_90d jsonb;
  series_12m jsonb;
  platform_revenue_total numeric;
  commission_spend numeric;
  commission_payout_fees numeric;
  lifetime_gmv numeric;
  topup_cycles bigint;
  topup_margin_assumed_thb numeric;
  topup_pg_fee_assumed_thb numeric;
  margin_per_cycle numeric;
  pg_per_cycle numeric;
  topup_paid_thb_total numeric;
  topup_paid_gold_total numeric;
  topup_paid_thb_today numeric;
begin
  if not public.is_admin() then raise exception 'FORBIDDEN'; end if;

  select coalesce(sum(amount), 0) into gold_liability
  from public.coin_ledger where account = 'wallet';

  select coalesce(sum(amount), 0) into diamond_outstanding
  from public.coin_ledger where account = 'writer_payable';

  select coalesce(sum(amount), 0) into platform_revenue_total
  from public.coin_ledger where account = 'platform_revenue';

  select coalesce(sum(cl.amount), 0) into commission_spend
  from public.coin_ledger cl
  join public.ledger_transactions lt on lt.id = cl.transaction_id
  where cl.account = 'platform_revenue'
    and lt.kind in ('chapter_unlock', 'work_unlock', 'tip');

  select coalesce(sum(fee_amount), 0) into commission_payout_fees
  from public.payout_requests
  where status <> 'rejected';

  select coalesce(sum(-cl.amount), 0) into lifetime_gmv
  from public.coin_ledger cl
  join public.ledger_transactions lt on lt.id = cl.transaction_id
  where cl.account = 'wallet'
    and cl.amount < 0
    and lt.kind in ('chapter_unlock', 'work_unlock', 'tip');

  -- Real customer top-up (Omise successful only)
  if to_regclass('public.gateway_payments') is not null then
    select
      coalesce(sum(amount_thb), 0),
      coalesce(sum(coins), 0),
      coalesce(sum(amount_thb) filter (
        where (timezone('Asia/Bangkok', coalesce(completed_at, created_at)))::date = today
      ), 0)
    into topup_paid_thb_total, topup_paid_gold_total, topup_paid_thb_today
    from public.gateway_payments
    where status = 'successful';
  else
    topup_paid_thb_total := 0;
    topup_paid_gold_total := 0;
    topup_paid_thb_today := 0;
  end if;

  select coalesce(assumed_margin_thb, 58), coalesce(assumed_pg_fee_thb, 17)
    into margin_per_cycle, pg_per_cycle
  from public.reader_topup_cycle_settings
  where singleton;
  if not found then
    margin_per_cycle := 58;
    pg_per_cycle := 17;
  end if;

  select coalesce(sum(cycles_completed), 0) into topup_cycles
  from public.reader_topup_cycle;

  topup_margin_assumed_thb := topup_cycles * margin_per_cycle;
  topup_pg_fee_assumed_thb := topup_cycles * pg_per_cycle;

  -- Wallet top-ups including Omise gateway_topup
  select coalesce(sum(cl.amount), 0) into topup_today
  from public.coin_ledger cl
  join public.ledger_transactions lt on lt.id = cl.transaction_id
  where cl.account = 'wallet'
    and cl.amount > 0
    and lt.kind in ('admin_adjustment', 'mock_topup', 'check_in', 'referral_reward', 'gateway_topup')
    and (timezone('Asia/Bangkok', lt.created_at))::date = today;

  select coalesce(sum(-cl.amount), 0) into gmv_today
  from public.coin_ledger cl
  join public.ledger_transactions lt on lt.id = cl.transaction_id
  where cl.account = 'wallet'
    and cl.amount < 0
    and lt.kind in ('chapter_unlock', 'work_unlock', 'tip')
    and (timezone('Asia/Bangkok', lt.created_at))::date = today;

  select count(*)::int into works_published from public.works where status = 'published';
  select count(*)::int into works_total from public.works;
  select count(*)::int into chapters_published from public.chapters where status = 'published';
  select coalesce(sum(views), 0)::bigint into views_total from public.works;
  select count(*)::int into categories_active from public.categories where active;
  select count(*)::int into authors_pending from public.authors where status = 'pending';
  select count(*)::int into payouts_pending from public.payout_requests where status = 'pending';
  select count(*)::int into reports_open from public.reports where status in ('open', 'reviewing');
  select count(*)::int into takedowns_open from public.takedown_requests where status in ('open', 'reviewing');

  select coalesce(jsonb_agg(row_to_json(r)::jsonb), '[]'::jsonb) into recent
  from (
    select
      cl.id::text as id,
      coalesce(lt.reason, lt.kind::text) as label,
      lt.kind::text as kind,
      lt.created_at,
      cl.amount
    from public.coin_ledger cl
    join public.ledger_transactions lt on lt.id = cl.transaction_id
    where cl.account in ('wallet', 'writer_payable', 'platform_revenue')
    order by lt.created_at desc
    limit 8
  ) r;

  select coalesce(jsonb_agg(row_to_json(w)::jsonb), '[]'::jsonb) into top_works
  from (
    select id, title, coalesce(category, '') as category, rating::text as rating, coalesce(views, 0) as views
    from public.works
    where status = 'published'
    order by views desc nulls last, published_at desc nulls last
    limit 5
  ) w;

  -- Daily series (90d) for charts with day range selector
  with days as (
    select generate_series(today - 89, today, interval '1 day')::date as day
  ),
  wallet_days as (
    select
      (timezone('Asia/Bangkok', lt.created_at))::date as day,
      coalesce(sum(cl.amount) filter (
        where cl.amount > 0
          and lt.kind in ('admin_adjustment', 'mock_topup', 'check_in', 'referral_reward', 'gateway_topup')
      ), 0)::numeric as topup,
      coalesce(sum(-cl.amount) filter (
        where cl.amount < 0
          and lt.kind in ('chapter_unlock', 'work_unlock', 'tip')
      ), 0)::numeric as gmv
    from public.coin_ledger cl
    join public.ledger_transactions lt on lt.id = cl.transaction_id
    where cl.account = 'wallet'
      and (timezone('Asia/Bangkok', lt.created_at))::date >= today - 89
    group by 1
  ),
  unlock_days as (
    select
      (timezone('Asia/Bangkok', lt.created_at))::date as day,
      count(*)::int as unlocks
    from public.ledger_transactions lt
    where lt.kind in ('chapter_unlock', 'work_unlock')
      and (timezone('Asia/Bangkok', lt.created_at))::date >= today - 89
    group by 1
  ),
  commission_days as (
    select
      (timezone('Asia/Bangkok', lt.created_at))::date as day,
      coalesce(sum(cl.amount), 0)::numeric as commission
    from public.coin_ledger cl
    join public.ledger_transactions lt on lt.id = cl.transaction_id
    where cl.account = 'platform_revenue'
      and lt.kind in ('chapter_unlock', 'work_unlock', 'tip')
      and (timezone('Asia/Bangkok', lt.created_at))::date >= today - 89
    group by 1
  ),
  payout_fee_days as (
    select
      (timezone('Asia/Bangkok', pr.created_at))::date as day,
      coalesce(sum(pr.fee_amount), 0)::numeric as payout_fees
    from public.payout_requests pr
    where pr.status <> 'rejected'
      and (timezone('Asia/Bangkok', pr.created_at))::date >= today - 89
    group by 1
  ),
  paid_thb_days as (
    select
      (timezone('Asia/Bangkok', coalesce(gp.completed_at, gp.created_at)))::date as day,
      coalesce(sum(gp.amount_thb), 0)::numeric as paid_thb
    from public.gateway_payments gp
    where gp.status = 'successful'
      and (timezone('Asia/Bangkok', coalesce(gp.completed_at, gp.created_at)))::date >= today - 89
    group by 1
  )
  select coalesce(jsonb_agg(row_to_json(s)::jsonb order by s.day), '[]'::jsonb) into series_90d
  from (
    select
      d.day,
      coalesce(w.topup, 0)::numeric as topup,
      coalesce(w.gmv, 0)::numeric as gmv,
      coalesce(u.unlocks, 0)::int as unlocks,
      coalesce(c.commission, 0)::numeric as commission,
      coalesce(pf.payout_fees, 0)::numeric as payout_fees,
      coalesce(c.commission, 0)::numeric + coalesce(pf.payout_fees, 0)::numeric as commission_total,
      coalesce(t.paid_thb, 0)::numeric as paid_thb
    from days d
    left join wallet_days w on w.day = d.day
    left join unlock_days u on u.day = d.day
    left join commission_days c on c.day = d.day
    left join payout_fee_days pf on pf.day = d.day
    left join paid_thb_days t on t.day = d.day
  ) s;

  -- Keep series_30d for older UI (last 30 of 90)
  select coalesce(jsonb_agg(elem order by (elem->>'day')), '[]'::jsonb)
  into series_30d
  from jsonb_array_elements(series_90d) elem
  where (elem->>'day')::date >= today - 29;

  -- Monthly series (12 Bangkok months)
  with months as (
    select to_char(gs, 'YYYY-MM') as month_key,
           date_trunc('month', gs)::date as month_start
    from generate_series(
      (date_trunc('month', today) - interval '11 months')::date,
      date_trunc('month', today)::date,
      interval '1 month'
    ) gs
  ),
  wallet_months as (
    select
      to_char(timezone('Asia/Bangkok', lt.created_at), 'YYYY-MM') as month_key,
      coalesce(sum(cl.amount) filter (
        where cl.amount > 0
          and lt.kind in ('admin_adjustment', 'mock_topup', 'check_in', 'referral_reward', 'gateway_topup')
      ), 0)::numeric as topup,
      coalesce(sum(-cl.amount) filter (
        where cl.amount < 0
          and lt.kind in ('chapter_unlock', 'work_unlock', 'tip')
      ), 0)::numeric as gmv
    from public.coin_ledger cl
    join public.ledger_transactions lt on lt.id = cl.transaction_id
    where cl.account = 'wallet'
      and (timezone('Asia/Bangkok', lt.created_at))::date
        >= (date_trunc('month', today) - interval '11 months')::date
    group by 1
  ),
  unlock_months as (
    select
      to_char(timezone('Asia/Bangkok', lt.created_at), 'YYYY-MM') as month_key,
      count(*)::int as unlocks
    from public.ledger_transactions lt
    where lt.kind in ('chapter_unlock', 'work_unlock')
      and (timezone('Asia/Bangkok', lt.created_at))::date
        >= (date_trunc('month', today) - interval '11 months')::date
    group by 1
  ),
  commission_months as (
    select
      to_char(timezone('Asia/Bangkok', lt.created_at), 'YYYY-MM') as month_key,
      coalesce(sum(cl.amount), 0)::numeric as commission
    from public.coin_ledger cl
    join public.ledger_transactions lt on lt.id = cl.transaction_id
    where cl.account = 'platform_revenue'
      and lt.kind in ('chapter_unlock', 'work_unlock', 'tip')
      and (timezone('Asia/Bangkok', lt.created_at))::date
        >= (date_trunc('month', today) - interval '11 months')::date
    group by 1
  ),
  payout_fee_months as (
    select
      to_char(timezone('Asia/Bangkok', pr.created_at), 'YYYY-MM') as month_key,
      coalesce(sum(pr.fee_amount), 0)::numeric as payout_fees
    from public.payout_requests pr
    where pr.status <> 'rejected'
      and (timezone('Asia/Bangkok', pr.created_at))::date
        >= (date_trunc('month', today) - interval '11 months')::date
    group by 1
  ),
  paid_thb_months as (
    select
      to_char(timezone('Asia/Bangkok', coalesce(gp.completed_at, gp.created_at)), 'YYYY-MM') as month_key,
      coalesce(sum(gp.amount_thb), 0)::numeric as paid_thb
    from public.gateway_payments gp
    where gp.status = 'successful'
      and (timezone('Asia/Bangkok', coalesce(gp.completed_at, gp.created_at)))::date
        >= (date_trunc('month', today) - interval '11 months')::date
    group by 1
  )
  select coalesce(jsonb_agg(row_to_json(s)::jsonb order by s.month_key), '[]'::jsonb) into series_12m
  from (
    select
      m.month_key as month,
      coalesce(w.topup, 0)::numeric as topup,
      coalesce(w.gmv, 0)::numeric as gmv,
      coalesce(u.unlocks, 0)::int as unlocks,
      coalesce(c.commission, 0)::numeric as commission,
      coalesce(pf.payout_fees, 0)::numeric as payout_fees,
      coalesce(c.commission, 0)::numeric + coalesce(pf.payout_fees, 0)::numeric as commission_total,
      coalesce(t.paid_thb, 0)::numeric as paid_thb
    from months m
    left join wallet_months w on w.month_key = m.month_key
    left join unlock_months u on u.month_key = m.month_key
    left join commission_months c on c.month_key = m.month_key
    left join payout_fee_months pf on pf.month_key = m.month_key
    left join paid_thb_months t on t.month_key = m.month_key
  ) s;

  return jsonb_build_object(
    'gold_liability', gold_liability,
    'diamond_outstanding', diamond_outstanding,
    'gold_in_circulation', gold_liability,
    'diamond_in_circulation', diamond_outstanding,
    'platform_revenue_total', platform_revenue_total,
    'commission_spend', commission_spend,
    'commission_payout_fees', commission_payout_fees,
    'commission_withdraw_side', commission_spend + commission_payout_fees,
    'lifetime_gmv', lifetime_gmv,
    'topup_cycles_completed', topup_cycles,
    'topup_margin_assumed_thb', topup_margin_assumed_thb,
    'topup_pg_fee_assumed_thb', topup_pg_fee_assumed_thb,
    'topup_paid_thb_total', topup_paid_thb_total,
    'topup_paid_gold_total', topup_paid_gold_total,
    'topup_paid_thb_today', topup_paid_thb_today,
    'topup_today', topup_today,
    'gmv_today', gmv_today,
    'works_published', works_published,
    'works_total', works_total,
    'chapters_published', chapters_published,
    'views_total', views_total,
    'categories_active', categories_active,
    'authors_pending', authors_pending,
    'payouts_pending', payouts_pending,
    'reports_open', reports_open,
    'takedowns_open', takedowns_open,
    'recent', recent,
    'top_works', top_works,
    'series_30d', series_30d,
    'series_90d', series_90d,
    'series_12m', series_12m
  );
end;
$$;

revoke all on function public.admin_dashboard_stats() from public, anon, authenticated, service_role;
grant execute on function public.admin_dashboard_stats() to authenticated;

notify pgrst, 'reload schema';

commit;
