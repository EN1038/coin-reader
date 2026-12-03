import pg from 'pg';

const c = new pg.Client({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false },
});
await c.connect();
try {
  const settings = await c.query(`
    select
      collection_enabled,
      qualified_reads_enabled,
      achievements_enabled,
      achievements_auto_grant,
      reader_stats_enabled,
      creator_stats_enabled,
      creator_rewards_enabled,
      events_enabled,
      supporter_cosmetics_bridge_enabled,
      identity_cards_enabled,
      reading_wrapped_enabled
    from public.collection_settings
    where singleton = true
  `);

  const tables = await c.query(`
    select
      to_regclass('public.collection_items') as collection_items,
      to_regclass('public.collection_job_outbox') as outbox,
      to_regclass('public.creator_reward_defs') as creator_reward_defs,
      to_regclass('public.collection_events') as collection_events,
      to_regclass('public.user_identity_cards') as user_identity_cards,
      to_regclass('public.collection_asset_validations') as asset_validations
  `);

  const fns = await c.query(`
    select
      exists(select 1 from pg_proc where proname='collection_process_outbox') as process_outbox,
      exists(select 1 from pg_proc where proname='collection_evaluate_creator_rewards_for_user') as eval_creator,
      exists(select 1 from pg_proc where proname='collection_evaluate_events_for_user') as eval_events,
      exists(select 1 from pg_proc where proname='report_qualified_read_progress') as qualified_read
  `);

  const outbox = await c.query(`
    select status, count(*)::int as n
    from public.collection_job_outbox
    group by 1
    order by 1
  `);

  const bucket = await c.query(`
    select id from storage.buckets where id = 'collection-assets' limit 1
  `).catch(() => ({ rows: [] }));

  console.log(JSON.stringify({
    settings: settings.rows[0] ?? null,
    tables: tables.rows[0],
    functions: fns.rows[0],
    outbox_by_status: outbox.rows,
    collection_assets_bucket: Boolean(bucket.rows[0]),
  }, null, 2));
} finally {
  await c.end();
}
