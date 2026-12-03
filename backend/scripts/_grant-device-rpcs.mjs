import pg from 'pg';

if (!process.env.DATABASE_URL) {
  console.error('DATABASE_URL missing');
  process.exit(1);
}

const client = new pg.Client({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false },
});

await client.connect();
try {
  await client.query(`
    grant execute on function public.revoke_user_device(uuid) to authenticated, service_role;
    grant execute on function public.revoke_other_user_devices(text) to authenticated, service_role;
    grant execute on function public.revoke_current_user_device(text) to authenticated, service_role;
    grant execute on function public.list_my_devices() to authenticated, service_role;
    grant execute on function public.register_user_device(text, text, text, text) to authenticated, service_role;
    grant execute on function public.touch_user_device(text) to authenticated, service_role;
  `);

  const { rows } = await client.query(`
    select p.proname,
      has_function_privilege('authenticated', p.oid, 'execute') as auth_exec
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname in (
        'revoke_user_device','revoke_other_user_devices','revoke_current_user_device',
        'list_my_devices','register_user_device','touch_user_device'
      )
    order by 1
  `);
  console.log(JSON.stringify(rows, null, 2));
} catch (e) {
  console.error('GRANT_FAILED', e.message);
  process.exitCode = 1;
} finally {
  await client.end();
}
