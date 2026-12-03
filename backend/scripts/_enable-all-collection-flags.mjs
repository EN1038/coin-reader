import pg from 'pg';

const c = new pg.Client({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false },
});
await c.connect();
try {
  const before = await c.query(`
    select collection_enabled, qualified_reads_enabled, achievements_enabled,
           achievements_auto_grant, reader_stats_enabled, creator_stats_enabled,
           creator_rewards_enabled, events_enabled, supporter_cosmetics_bridge_enabled,
           identity_cards_enabled, reading_wrapped_enabled
    from public.collection_settings where singleton = true
  `);
  console.log('before', before.rows[0]);

  await c.query(`
    update public.collection_settings
    set
      collection_enabled = true,
      qualified_reads_enabled = true,
      achievements_enabled = true,
      achievements_auto_grant = true,
      reader_stats_enabled = true,
      creator_stats_enabled = true,
      creator_rewards_enabled = true,
      events_enabled = true,
      supporter_cosmetics_bridge_enabled = true,
      identity_cards_enabled = true,
      reading_wrapped_enabled = true,
      updated_at = now()
    where singleton = true
  `);

  // Requeue failed outbox so workers/manual drain can retry
  const req = await c.query(`
    update public.collection_job_outbox
    set status = 'pending',
        next_run_at = now(),
        last_error = coalesce(last_error, '') || ' | requeued after prod flag enable'
    where status in ('failed', 'dead')
    returning id, kind, status
  `);
  console.log('requeued', req.rowCount, req.rows.slice(0, 5));

  // One-shot drain
  const drain = await c.query(`select public.collection_process_outbox(100, 'prod-enable') as result`);
  console.log('drain', drain.rows[0]?.result);

  const after = await c.query(`
    select collection_enabled, qualified_reads_enabled, achievements_enabled,
           achievements_auto_grant, reader_stats_enabled, creator_stats_enabled,
           creator_rewards_enabled, events_enabled, supporter_cosmetics_bridge_enabled,
           identity_cards_enabled, reading_wrapped_enabled
    from public.collection_settings where singleton = true
  `);
  console.log('after', after.rows[0]);

  const outbox = await c.query(`
    select status, count(*)::int as n
    from public.collection_job_outbox
    group by 1 order by 1
  `);
  console.log('outbox', outbox.rows);
} finally {
  await c.end();
}
