import pg from 'pg';
const c = new pg.Client({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });
await c.connect();
const r = await c.query(`
  select
    to_regclass('public.creator_reward_defs') as creator_reward_defs,
    to_regclass('public.collection_events') as collection_events,
    to_regclass('public.user_identity_cards') as user_identity_cards,
    exists(select 1 from pg_proc where proname = 'collection_evaluate_creator_rewards_for_user') as eval_creator,
    exists(select 1 from pg_proc where proname = 'collection_evaluate_events_for_user') as eval_events,
    exists(select 1 from pg_proc where proname = 'collection_reclaim_stale_outbox') as reclaim_stale
`);
console.log(r.rows[0]);
await c.end();
