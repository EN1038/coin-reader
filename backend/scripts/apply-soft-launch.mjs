/**
 * Apply soft-launch migrations 0014–0019 and optionally seed superadmin.
 * Usage:
 *   DATABASE_URL=postgresql://... node backend/scripts/apply-soft-launch.mjs
 *   DATABASE_URL=... SUPERADMIN_EMAIL=you@example.com node backend/scripts/apply-soft-launch.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const migrationsDir = path.resolve(__dirname, '../migrations');
const files = [
  '0014_harden_access.sql',
  '0015_admin_grant_gold.sql',
  '0016_writer_tiers.sql',
  '0017_payout_admin_helpers.sql',
  '0018_writer_apply_payout_profile.sql',
  '0019_work_types.sql',
  '0020_reader_adult_categories.sql',
  '0021_extra_categories.sql',
  '0022_authors_apply_grants.sql',
  '0023_writer_apply_marketing_code.sql',
  '0024_writer_commission_v2.sql',
  '0025_payout_methods_light.sql',
  '0026_age_rating_labels.sql',
  '0027_pending_review_status.sql',
  '0027b_pending_review_rpcs.sql',
  '0028_writer_deal_codes.sql',
  '0029_gold_promo_codes.sql',
];

if (!process.env.DATABASE_URL) {
  console.error('DATABASE_URL missing');
  process.exit(1);
}

const client = new pg.Client({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false },
  connectionTimeoutMillis: 30000,
});

await client.connect();
console.log('connected');

for (const name of files) {
  const sql = fs.readFileSync(path.join(migrationsDir, name), 'utf8');
  console.log('running', name, `(${sql.length} chars)`);
  try {
    await client.query(sql);
    console.log('ok', name);
  } catch (err) {
    console.error('FAIL', name);
    console.error(err.message);
    await client.end();
    process.exit(1);
  }
}

const email = (process.env.SUPERADMIN_EMAIL || '').trim().toLowerCase();
if (email) {
  const r = await client.query(
    `insert into public.app_admins(user_id, role)
     select u.id, 'superadmin'
     from auth.users u
     where lower(u.email) = $1
     on conflict (user_id) do update set role = excluded.role
     returning user_id, role`,
    [email],
  );
  if (!r.rowCount) {
    console.warn('superadmin seed: no auth.users row for', email, '— create account first then re-run');
  } else {
    console.log('superadmin seeded', r.rows[0]);
  }
}

await client.query(
  `update public.platform_settings
   set mock_enabled = false
   where singleton = true`,
);

const checks = await client.query(`
  select
    (select count(*)::int from public.writer_tier_defs) as tier_defs,
    (select mock_enabled from public.platform_settings where singleton) as mock_enabled,
    exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
           where n.nspname='public' and p.proname='admin_grant_gold') as admin_grant_gold,
    exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
           where n.nspname='public' and p.proname='writer_achievement') as writer_achievement,
    exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
           where n.nspname='public' and p.proname='admin_list_payouts') as admin_list_payouts,
    exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
           where n.nspname='public' and p.proname='my_writer_finance') as my_writer_finance
`);
console.log('verify', checks.rows[0]);

const admins = await client.query(`
  select u.email, a.role
  from public.app_admins a
  join auth.users u on u.id = a.user_id
  order by u.email
`);
console.log('admins', admins.rows);

console.log('soft-launch apply ok');
await client.end();
