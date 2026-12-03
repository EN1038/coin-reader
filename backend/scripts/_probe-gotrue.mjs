import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const require = createRequire(import.meta.url);
const { createClient } = require(path.join(root, 'web/node_modules/@supabase/supabase-js'));
for (const file of [path.join(root, 'web/.env'), path.join(root, 'backend/.env'), path.join(root, '.env')]) {
  if (!fs.existsSync(file)) continue;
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

const c = new pg.Client({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });
await c.connect();
const cols = await c.query(`select column_name from information_schema.columns where table_schema='auth' and table_name='users' order by 1`);
console.log('auth.users cols', cols.rows.map((r) => r.column_name).join(','));
const admin = (await c.query(`
  select u.* from auth.users u
  join public.app_admins a on a.user_id=u.id where a.role='superadmin' limit 1
`)).rows[0];
const synth = (await c.query(`select * from auth.users where email like 'sec-reader-%' order by created_at desc limit 1`)).rows[0];
function pick(u) {
  if (!u) return null;
  return {
    id: u.id,
    email: u.email,
    role: u.role,
    aud: u.aud,
    instance_id: u.instance_id,
    email_confirmed_at: u.email_confirmed_at,
    is_sso_user: u.is_sso_user,
    is_anonymous: u.is_anonymous,
    deleted_at: u.deleted_at,
    banned_until: u.banned_until,
    confirmation_token: u.confirmation_token ? 'set' : null,
    recovery_token: u.recovery_token ? 'set' : null,
    email_change_token_new: u.email_change_token_new ? 'set' : null,
    email_change: u.email_change,
    phone: u.phone,
    confirmed_at: u.confirmed_at,
  };
}
console.log('admin', pick(admin));
console.log('synth', pick(synth));
const idents = await c.query(`select user_id, provider, provider_id, identity_data from auth.identities where user_id = any($1::uuid[])`, [[admin?.id, synth?.id].filter(Boolean)]);
console.log('idents', idents.rows);

// Try sign-in existing admin
const sb = createClient(process.env.VITE_SUPABASE_URL, process.env.VITE_SUPABASE_ANON_KEY, { auth: { persistSession: false } });
await c.query(`update auth.users set encrypted_password=crypt('TwilightPhase1!', gen_salt('bf')) where id=$1`, [admin.id]);
const a = await sb.auth.signInWithPassword({ email: admin.email, password: 'TwilightPhase1!' });
console.log('admin sign', a.error?.message || 'ok', !!a.data.session);

if (synth) {
  // Align synth fields to admin
  await c.query(`
    update auth.users set
      instance_id = $2,
      aud = 'authenticated',
      role = 'authenticated',
      email_confirmed_at = now(),
      confirmation_token = '',
      recovery_token = '',
      email_change_token_new = '',
      email_change = '',
      is_sso_user = false,
      is_anonymous = coalesce(is_anonymous, false),
      deleted_at = null,
      banned_until = null,
      encrypted_password = crypt('TwilightReader1!', gen_salt('bf')),
      updated_at = now()
    where id = $1
  `, [synth.id, admin.instance_id]);
  const s = await sb.auth.signInWithPassword({ email: synth.email, password: 'TwilightReader1!' });
  console.log('synth after align', s.error?.message || 'ok', !!s.data.session);
}
await c.end();
