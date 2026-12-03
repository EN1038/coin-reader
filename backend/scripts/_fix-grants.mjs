import pg from 'pg';

const client = new pg.Client({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });
await client.connect();
await client.query('reset role');

await client.query(`
  grant select on public.collection_settings to authenticated;
  grant select on public.collection_items to anon, authenticated;
  grant select on public.collection_grant_events to authenticated;
  grant select on public.collection_grant_revocations to authenticated;
  grant select on public.collection_ownership to authenticated;
  grant select on public.collection_equipment to authenticated;
  grant select on public.reader_qualified_read_sessions to authenticated;
  grant select on public.reader_qualified_reads to authenticated;
  grant select on public.reader_qualified_read_periods to authenticated;
`);

const priv = await client.query(`
  select
    has_table_privilege('authenticated', 'public.collection_items', 'SELECT') as auth_items_select,
    has_table_privilege('anon', 'public.collection_items', 'SELECT') as anon_items_select,
    has_table_privilege('authenticated', 'public.collection_ownership', 'SELECT') as auth_own_select,
    has_table_privilege(current_user, 'public.collection_items', 'SELECT') as me_items_select,
    current_user as me,
    session_user as session_user
`);
console.log(priv.rows[0]);

const count = await client.query(`select count(*)::int n from public.collection_items`);
console.log('owner count', count.rows[0].n);

await client.query(`set role authenticated`);
try {
  const c2 = await client.query(`select count(*)::int n from public.collection_items`);
  console.log('as authenticated count', c2.rows[0].n);
} catch (e) {
  console.log('as authenticated FAIL', e.message);
}
await client.query('reset role');
await client.end();
