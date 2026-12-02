import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
function loadEnv(file) {
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const t = line.trim();
    if (!t || t.startsWith('#')) continue;
    const i = t.indexOf('=');
    if (i < 1) continue;
    const k = t.slice(0, i).trim();
    let v = t.slice(i + 1).trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
    if (!process.env[k]) process.env[k] = v;
  }
}
loadEnv(path.join(root, 'web/.env'));
loadEnv(path.join(root, 'web/.env.local'));
loadEnv(path.join(root, 'backend/.env'));

const email = (process.env.PROBE_EMAIL || 'admin@admin.com').toLowerCase();
const client = new pg.Client({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });
await client.connect();
try {
  const u = await client.query(
    `
    select id::text, email, email_confirmed_at is not null as confirmed,
           encrypted_password is not null as has_password,
           banned_until, deleted_at,
           confirmation_token is null as conf_tok_null,
           length(coalesce(confirmation_token,'')) as conf_tok_len,
           length(coalesce(recovery_token,'')) as rec_tok_len,
           raw_app_meta_data, raw_user_meta_data,
           created_at, last_sign_in_at, updated_at
    from auth.users
    where lower(email) = $1
    `,
    [email],
  );
  console.log('user', u.rows[0] || null);

  if (u.rows[0]) {
    const id = u.rows[0].id;
    const admin = await client.query(`select role from public.app_admins where user_id=$1::uuid`, [id]);
    console.log('app_admins', admin.rows);
    const idents = await client.query(
      `
      select id::text, provider, identity_data->>'email' as email,
             identity_data ? 'sub' as has_sub
      from auth.identities where user_id=$1::uuid
      `,
      [id],
    );
    console.log('identities', idents.rows);

    // common GoTrue footgun: null tokens vs ''
    const tok = await client.query(
      `
      select
        confirmation_token is null as confirmation_token_null,
        recovery_token is null as recovery_token_null,
        email_change_token_new is null as email_change_token_new_null,
        email_change_token_current is null as email_change_token_current_null,
        reauthentication_token is null as reauthentication_token_null
      from auth.users where id=$1::uuid
      `,
      [id],
    );
    console.log('null_tokens', tok.rows[0]);
  }

  console.log('supabase_url', process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL || '(missing)');
} finally {
  await client.end();
}
