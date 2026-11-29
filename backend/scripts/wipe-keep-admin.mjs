/**
 * Wipe demo/catalog/finance data; keep only superadmin auth user(s).
 * Usage: DATABASE_URL=... node backend/scripts/wipe-keep-admin.mjs
 * Optional: KEEP_ADMIN_EMAIL=demo@example.com (default: all app_admins.role=superadmin)
 */
import pg from 'pg';

if (!process.env.DATABASE_URL) {
  console.error('DATABASE_URL missing');
  process.exit(1);
}

const keepEmail = (process.env.KEEP_ADMIN_EMAIL || '').trim().toLowerCase();

const client = new pg.Client({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false },
  connectionTimeoutMillis: 30000,
});

await client.connect();
await client.query('begin');

try {
  // Resolve admin ids to keep
  const admins = await client.query(
    keepEmail
      ? `select a.user_id, u.email, a.role
         from public.app_admins a
         join auth.users u on u.id = a.user_id
         where a.role = 'superadmin' and lower(u.email) = $1`
      : `select a.user_id, u.email, a.role
         from public.app_admins a
         join auth.users u on u.id = a.user_id
         where a.role = 'superadmin'`,
    keepEmail ? [keepEmail] : [],
  );
  if (!admins.rowCount) throw new Error('No superadmin to keep — abort');
  const keepIds = admins.rows.map((r) => r.user_id);
  console.log('keeping admins', admins.rows.map((r) => ({ email: r.email, role: r.role })));

  // Drop append-only protection briefly (owner only)
  await client.query(`
    do $$
    declare t text;
    begin
      foreach t in array array['coin_ledger','ledger_transactions','audit_log']
      loop
        if to_regclass('public.'||t) is not null then
          execute format('alter table public.%I disable trigger user', t);
        end if;
      end loop;
    end $$;
  `);

  const run = async (sql, params = []) => {
    const r = await client.query(sql, params);
    console.log('ok', sql.replace(/\s+/g, ' ').slice(0, 72), '→', r.rowCount);
  };

  // Content / money / social (order matters)
  await run(`delete from public.comment_likes`);
  await run(`delete from public.comments`);
  await run(`delete from public.work_ratings`);
  await run(`delete from public.reading_progress`);
  await run(`delete from public.bookshelf`);
  await run(`delete from public.unlocks`);
  await run(`delete from public.work_purchases`);
  await run(`delete from public.mock_payments`);
  await run(`delete from public.payout_requests`);
  await run(`delete from public.reports`);
  await run(`delete from public.takedown_requests`);
  await run(`delete from public.chapter_pages`);
  await run(`delete from public.chapter_contents`);
  await run(`delete from public.chapters`);
  await run(`delete from public.works`);
  await run(`delete from public.writer_tier_history`);
  await run(`delete from public.author_tier_state`);
  await run(`delete from public.author_documents`);
  await run(`delete from public.authors`);
  await run(`delete from public.hero_banners`);
  await run(`delete from public.coin_ledger`);
  await run(`delete from public.ledger_transactions`);
  await run(`delete from public.audit_log`);
  await run(`delete from public.categories`);

  // Non-admin app_admins
  await run(
    `delete from public.app_admins where user_id <> all($1::uuid[])`,
    [keepIds],
  );

  // Profiles of non-admins
  await run(
    `delete from public.profiles where id <> all($1::uuid[])`,
    [keepIds],
  );

  // Auth users except keep
  await run(
    `delete from auth.users where id <> all($1::uuid[])`,
    [keepIds],
  );

  // Soft-launch settings
  await run(`update public.platform_settings set mock_enabled = false where singleton = true`);

  // Re-enable triggers
  await client.query(`
    do $$
    declare t text;
    begin
      foreach t in array array['coin_ledger','ledger_transactions','audit_log']
      loop
        if to_regclass('public.'||t) is not null then
          execute format('alter table public.%I enable trigger user', t);
        end if;
      end loop;
    end $$;
  `);

  await client.query('commit');
} catch (e) {
  await client.query('rollback');
  console.error('WIPE FAILED', e.message);
  await client.end();
  process.exit(1);
}

const check = await client.query(`
  select
    (select count(*)::int from auth.users) as users,
    (select count(*)::int from public.app_admins) as admins,
    (select count(*)::int from public.profiles) as profiles,
    (select count(*)::int from public.authors) as authors,
    (select count(*)::int from public.works) as works,
    (select count(*)::int from public.chapters) as chapters,
    (select count(*)::int from public.coin_ledger) as ledger_rows,
    (select count(*)::int from public.payout_requests) as payouts
`);
const emails = await client.query(`
  select u.email, a.role
  from auth.users u
  left join public.app_admins a on a.user_id = u.id
`);
console.log('remaining', check.rows[0]);
console.log('accounts', emails.rows);
console.log('wipe-keep-admin ok');
await client.end();
