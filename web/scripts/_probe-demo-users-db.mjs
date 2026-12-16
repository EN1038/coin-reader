import pg from 'pg';

const url = process.env.SUPABASE_DB_URL || process.env.DATABASE_URL;
if (!url) {
  console.error('SUPABASE_DB_URL missing');
  process.exit(1);
}

const client = new pg.Client({
  connectionString: url,
  ssl: { rejectUnauthorized: false },
});
await client.connect();
try {
  const { rows } = await client.query(`
    select
      u.email,
      u.id::text as user_id,
      u.email_confirmed_at is not null as confirmed,
      u.last_sign_in_at,
      u.banned_until,
      (u.encrypted_password = crypt('demo1234', u.encrypted_password)) as password_demo1234,
      exists(select 1 from public.app_admins a where a.user_id = u.id) as is_admin,
      exists(select 1 from public.authors a where a.user_id = u.id) as is_author
    from auth.users u
    where lower(u.email) in ('demo@example.com', 'writer@example.com')
    order by u.email
  `);
  console.log(JSON.stringify({ found: rows.length, users: rows }, null, 2));
} finally {
  await client.end();
}
