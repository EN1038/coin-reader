/**
 * Create/update soft-launch superadmin credentials.
 * Usage: DATABASE_URL=postgresql://... node backend/scripts/set-admin-credentials.mjs
 * Optional: ADMIN_EMAIL=... ADMIN_PASSWORD=...
 */
import crypto from 'node:crypto';
import pg from 'pg';

const email = (process.env.ADMIN_EMAIL || 'admin@admin.com').trim().toLowerCase();
const password = process.env.ADMIN_PASSWORD || 'admin123';
const displayName = process.env.ADMIN_DISPLAY_NAME || 'แอดมิน';

if (!process.env.DATABASE_URL) {
  console.error('DATABASE_URL missing');
  process.exit(1);
}
if (password.length < 6) {
  console.error('password must be at least 6 characters');
  process.exit(1);
}

const client = new pg.Client({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false },
  connectionTimeoutMillis: 30000,
});

await client.connect();
await client.query(`create extension if not exists pgcrypto`);

const existing = await client.query(
  `select id from auth.users where lower(email) = lower($1) limit 1`,
  [email],
);

let userId;
if (existing.rowCount) {
  userId = existing.rows[0].id;
  await client.query(
    `update auth.users
     set encrypted_password = crypt($2, gen_salt('bf')),
         email_confirmed_at = coalesce(email_confirmed_at, now()),
         raw_user_meta_data = coalesce(raw_user_meta_data, '{}'::jsonb)
           || jsonb_build_object('display_name', $3::text),
         updated_at = now()
     where id = $1`,
    [userId, password, displayName],
  );
  console.log('updated password for', email);
} else {
  userId = crypto.randomUUID();
  await client.query(
    `insert into auth.users (
      instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
      raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
      confirmation_token, recovery_token, email_change_token_new, email_change
    ) values (
      '00000000-0000-0000-0000-000000000000', $1, 'authenticated', 'authenticated', $2,
      crypt($3, gen_salt('bf')), now(),
      '{"provider":"email","providers":["email"]}'::jsonb,
      jsonb_build_object('display_name', $4::text),
      now(), now(), '', '', '', ''
    )`,
    [userId, email, password, displayName],
  );
  await client.query(
    `insert into auth.identities (
      id, user_id, identity_data, provider, provider_id, last_sign_in_at, created_at, updated_at
    ) values (
      $1::uuid, $1::uuid,
      jsonb_build_object('sub', $1::text, 'email', $2::text, 'email_verified', true),
      'email', $1::text, now(), now(), now()
    )
    on conflict do nothing`,
    [userId, email],
  );
  console.log('created user', email);
}

await client.query(
  `insert into public.profiles (id, display_name, status)
   values ($1, $2, 'active')
   on conflict (id) do update
     set display_name = excluded.display_name,
         status = 'active'`,
  [userId, displayName],
);

await client.query(
  `insert into public.app_admins (user_id, role)
   values ($1, 'superadmin')
   on conflict (user_id) do update set role = 'superadmin'`,
  [userId],
);

const removed = await client.query(
  `delete from public.app_admins where user_id <> $1 returning user_id`,
  [userId],
);
if (removed.rowCount) {
  console.log('removed other admins:', removed.rowCount);
}

const check = await client.query(
  `select u.email, a.role, p.display_name
   from public.app_admins a
   join auth.users u on u.id = a.user_id
   left join public.profiles p on p.id = a.user_id
   order by u.email`,
);
console.log('admins now', check.rows);
await client.end();
