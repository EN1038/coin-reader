import pg from 'pg';

const client = new pg.Client({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });
await client.connect();

const tables = [
  'reader_reading_stats', 'reader_stats', 'reader_affinity', 'achievements', 'achievement_defs',
  'user_achievements', 'collection_items', 'collection_ownership', 'collection_outbox',
  'outbox_jobs', 'creator_reward_defs', 'collection_events', 'event_defs',
  'identity_cards', 'reader_wrapped', 'copyright_contact', 'takedown_requests',
  'feature_flags',
];
const t = await client.query(`
  select relname from pg_class c
  join pg_namespace n on n.oid=c.relnamespace
  where n.nspname='public' and c.relkind='r'
    and relname = any($1::text[])
  order by 1
`, [tables]);
console.log('tables_present', t.rows.map((r) => r.relname));

const like = await client.query(`
  select relname from pg_class c
  join pg_namespace n on n.oid=c.relnamespace
  where n.nspname='public' and c.relkind='r'
    and (
      relname ilike '%outbox%' or relname ilike '%achievement%'
      or relname ilike '%affinity%' or relname ilike '%wrapped%'
      or relname ilike '%identity%' or relname ilike '%reader_stat%'
      or relname ilike '%collection%' or relname ilike '%copyright%'
    )
  order by 1
`);
console.log('related_tables', like.rows.map((r) => r.relname));

const fns = await client.query(`
  select p.proname from pg_proc p
  join pg_namespace n on n.oid=p.pronamespace
  where n.nspname='public' and (
    p.proname in (
      'apply_reader_topup_cycle','admin_mock_pay_payout','submit_takedown',
      'get_copyright_contact','admin_upsert_copyright_contact','admin_list_takedowns',
      'evaluate_reader_achievements','collection_outbox_reclaim_stale',
      'reclaim_stale_collection_outbox'
    )
    or p.proname ilike '%outbox%'
    or p.proname ilike '%wrapped%'
    or p.proname ilike '%age_rating%'
  )
  order by 1
`);
console.log('key_fns', fns.rows.map((r) => r.proname));

const cols = await client.query(`
  select table_name, column_name from information_schema.columns
  where table_schema='public' and (
    (table_name='works' and column_name='age_rating')
    or (table_name='takedown_requests' and column_name in ('reporter_email','good_faith','reporter_name'))
    or (table_name='collection_items' and column_name ilike '%verif%')
    or (table_name='hero_banners' and column_name ilike '%overlay%')
  )
  order by 1,2
`);
console.log('key_cols', cols.rows);

const flags = await client.query(`
  select to_regclass('public.feature_flags') is not null as has_flags
`);
if (flags.rows[0].has_flags) {
  const fr = await client.query(`select key, enabled from public.feature_flags where key ilike '%collection%' or key ilike '%achievement%' order by 1`);
  console.log('flags', fr.rows);
}

// 0100 / 0101 content checks
const topup = await client.query(`select pg_get_functiondef('public.apply_reader_topup_cycle(uuid,numeric,uuid)'::regprocedure) as d`);
const pay = await client.query(`select pg_get_functiondef('public.admin_mock_pay_payout(uuid,text)'::regprocedure) as d`);
console.log('0100_v_progress', topup.rows[0].d.includes('v_progress'));
console.log('0101_no_mock_gate', !pay.rows[0].d.includes('mock_enabled'));
console.log('0102_copyright_contact', (await client.query(`select to_regclass('public.copyright_contact') is not null as ok`)).rows[0].ok);
console.log('0102_get_contact', (await client.query(`select to_regprocedure('public.get_copyright_contact()') is not null as ok`)).rows[0].ok);

await client.end();
