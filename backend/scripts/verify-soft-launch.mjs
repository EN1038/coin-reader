/**
 * Non-secret counts + RPC presence for soft-launch readiness.
 * Usage: DATABASE_URL=postgresql://... node backend/scripts/verify-soft-launch.mjs
 */
import pg from 'pg';

if (!process.env.DATABASE_URL) {
  console.error('DATABASE_URL missing');
  process.exit(1);
}

const client = new pg.Client({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false },
  connectionTimeoutMillis: 20000,
});

await client.connect();
const q = async (sql) => (await client.query(sql)).rows;

const row = (await q(`
  select
    (select count(*)::int from auth.users) as users,
    (select count(*)::int from public.app_admins where role = 'superadmin') as superadmins,
    (select count(*)::int from public.authors where status = 'approved') as approved_authors,
    (select count(*)::int from public.works) as works,
    (select count(*)::int from public.chapters where pricing = 'coin' and coin_price > 0) as paid_chapters,
    (select count(*)::int from public.writer_tier_defs) as tier_defs,
    (select mock_enabled from public.platform_settings where singleton) as mock_enabled
`))[0];

const fns = await q(`
  select p.proname
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public'
    and p.proname in (
      'unlock_chapter','unlock_work','admin_grant_gold','admin_list_users',
      'request_payout','admin_review_payout','admin_mock_pay_payout',
      'admin_verify_author_bank','my_writer_finance','writer_achievement',
      'can_read_chapter','author_fee_bps'
    )
  order by 1
`);

console.log('counts', row);
console.log('rpcs', fns.map((r) => r.proname));
const needed = [
  'admin_grant_gold', 'admin_list_users', 'admin_mock_pay_payout', 'admin_review_payout',
  'admin_verify_author_bank', 'author_fee_bps', 'can_read_chapter', 'my_writer_finance',
  'request_payout', 'unlock_chapter', 'unlock_work', 'writer_achievement',
];
const have = new Set(fns.map((r) => r.proname));
const missing = needed.filter((n) => !have.has(n));
if (missing.length || Number(row.tier_defs) !== 5 || row.mock_enabled !== false || Number(row.superadmins) < 1) {
  console.error('NOT_READY', { missing, tier_defs: row.tier_defs, mock_enabled: row.mock_enabled, superadmins: row.superadmins });
  await client.end();
  process.exit(1);
}
console.log('soft-launch READY');
await client.end();
