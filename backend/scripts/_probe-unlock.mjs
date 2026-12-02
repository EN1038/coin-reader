import pg from 'pg';
const c = new pg.Client({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });
await c.connect();
const fns = await c.query(`
  select p.proname, pg_get_function_identity_arguments(p.oid) args
  from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where n.nspname='public' and p.proname in ('unlock_chapter','soft_mock_topup_pack','admin_adjust_wallet')
  order by 1
`);
console.log(fns.rows);
const settings = await c.query(`
  select key, value from public.platform_settings
  where key ilike '%mock%' or key ilike '%topup%' or key ilike '%payment%'
  limit 20
`).catch(() => ({ rows: [] }));
console.log('settings', settings.rows);
const ps = await c.query(`select * from public.platform_settings limit 1`);
console.log('platform_settings keys', Object.keys(ps.rows[0] || {}));
await c.end();
