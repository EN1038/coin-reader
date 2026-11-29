/**
 * Security gate for Phase 3: GoTrue sign-in + Storage RLS + asset validation RPC.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '../..');
const require = createRequire(import.meta.url);
const { createClient } = require(path.join(root, 'web/node_modules/@supabase/supabase-js'));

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
loadEnv(path.join(root, 'backend/.env'));
loadEnv(path.join(root, '.env'));

const results = [];
function pass(n, d) { results.push({ status: 'PASS', name: n, detail: d }); console.log('PASS    ', n, d || ''); }
function fail(n, d) { results.push({ status: 'FAIL', name: n, detail: d }); console.log('FAIL    ', n, d); }
function blocked(n, d) { results.push({ status: 'BLOCKED', name: n, detail: d }); console.log('BLOCKED ', n, d); }

const DATABASE_URL = process.env.DATABASE_URL;
const SUPABASE_URL = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL;
const ANON_KEY = process.env.VITE_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY;
const READER_PASSWORD = 'TwilightReader1!';
const CREATOR_PASSWORD = 'TwilightCreator1!';
const suffix = Date.now().toString(36);
const outPath = path.join(root, 'docs/twilight-phase1-screenshots/phase2-security-storage-suite.json');

function tinyPng() {
  // 1x1 PNG
  return Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO5W2XQAAAAASUVORK5CYII=',
    'base64',
  );
}

const client = new pg.Client({ connectionString: DATABASE_URL, ssl: { rejectUnauthorized: false } });
await client.connect();

try {
  const admin = (await client.query(`
    select u.id::text id, u.email from auth.users u
    join public.app_admins a on a.user_id=u.id where a.role='superadmin' limit 1
  `)).rows[0];

  async function ensureUser(email, password, display) {
    let row = (await client.query(`select id::text id from auth.users where lower(email)=lower($1)`, [email])).rows[0];
    if (!row) {
      const id = crypto.randomUUID();
      await client.query(`
        insert into auth.users (
          instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
          raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
          confirmation_token, recovery_token, email_change_token_new, email_change,
          email_change_token_current, phone_change, phone_change_token, reauthentication_token,
          is_sso_user, is_anonymous
        ) values (
          '00000000-0000-0000-0000-000000000000', $1::uuid, 'authenticated','authenticated',$2,
          crypt($3, gen_salt('bf')), now(),
          '{"provider":"email","providers":["email"]}'::jsonb,
          jsonb_build_object('display_name',$4::text), now(), now(),
          '', '', '', '',
          '', '', '', '',
          false, false
        )
      `, [id, email, password, display]);
      row = { id };
    }
    // Align GoTrue-required empty tokens (null tokens cause "Database error querying schema")
    await client.query(`
      update auth.users set
        encrypted_password = crypt($2, gen_salt('bf')),
        email_confirmed_at = coalesce(email_confirmed_at, now()),
        confirmation_token = coalesce(confirmation_token, ''),
        recovery_token = coalesce(recovery_token, ''),
        email_change_token_new = coalesce(email_change_token_new, ''),
        email_change_token_current = coalesce(email_change_token_current, ''),
        email_change = coalesce(email_change, ''),
        phone_change = coalesce(phone_change, ''),
        phone_change_token = coalesce(phone_change_token, ''),
        reauthentication_token = coalesce(reauthentication_token, ''),
        is_sso_user = false,
        is_anonymous = false,
        deleted_at = null,
        banned_until = null,
        updated_at = now()
      where id = $1::uuid
    `, [row.id, password]);
    const ident = await client.query(`select id from auth.identities where user_id=$1::uuid and provider='email'`, [row.id]);
    if (!ident.rows[0]) {
      await client.query(`
        insert into auth.identities (id, user_id, identity_data, provider, provider_id, last_sign_in_at, created_at, updated_at)
        values ($1::uuid,$1::uuid, jsonb_build_object('sub',$1::text,'email',$2::text,'email_verified',true),
                'email',$1::text, now(), now(), now())
      `, [row.id, email]);
    } else {
      await client.query(`
        update auth.identities
        set identity_data = coalesce(identity_data,'{}'::jsonb) || jsonb_build_object('email',$2::text,'email_verified',true,'sub',$1::text),
            updated_at=now()
        where user_id=$1::uuid and provider='email'
      `, [row.id, email]);
    }
    await client.query(`
      insert into public.profiles(id, display_name, status) values ($1::uuid,$2,'active')
      on conflict (id) do update set display_name=excluded.display_name
    `, [row.id, display]);
    return row.id;
  }

  const readerEmail = `sec-reader-${suffix}@test.local`;
  const creatorEmail = `sec-creator-${suffix}@test.local`;
  const readerId = await ensureUser(readerEmail, READER_PASSWORD, 'Sec Reader');
  const creatorId = await ensureUser(creatorEmail, CREATOR_PASSWORD, 'Sec Creator');

  // Ensure creator has author row
  const author = (await client.query(`select id from public.authors where user_id=$1::uuid`, [creatorId])).rows[0];
  if (!author) {
    await client.query(`
      insert into public.authors(id, user_id, display_name, status, approved_at, contract_version, contract_accepted_at)
      values ($1::uuid,$2::uuid,'Sec Creator','approved',now(),'v1',now())
    `, [crypto.randomUUID(), creatorId]);
  }

  const readerSb = createClient(SUPABASE_URL, ANON_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  const creatorSb = createClient(SUPABASE_URL, ANON_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  const adminSb = createClient(SUPABASE_URL, ANON_KEY, { auth: { persistSession: false, autoRefreshToken: false } });

  const rSign = await readerSb.auth.signInWithPassword({ email: readerEmail, password: READER_PASSWORD });
  if (rSign.error || !rSign.data.session) {
    fail('GoTrue reader sign-in', rSign.error?.message || 'no session');
  } else {
    pass('GoTrue reader sign-in', readerEmail);
  }

  const cSign = await creatorSb.auth.signInWithPassword({ email: creatorEmail, password: CREATOR_PASSWORD });
  if (cSign.error || !cSign.data.session) {
    fail('GoTrue creator sign-in', cSign.error?.message || 'no session');
  } else {
    pass('GoTrue creator sign-in', creatorEmail);
  }

  // Reader denied writing published/
  if (rSign.data.session) {
    const up = await readerSb.storage.from('collection-assets').upload(
      `published/reader-deny-${suffix}.png`,
      tinyPng(),
      { contentType: 'image/png', upsert: false },
    );
    if (up.error) pass('reader denied published/ upload via Storage API', up.error.message);
    else fail('reader denied published/ upload via Storage API', 'upload succeeded');
  } else {
    blocked('reader denied published/ upload via Storage API', 'no session');
  }

  // Creator can upload to own draft path
  if (cSign.data.session) {
    const path = `creator/${creatorId}/draft/frame-${suffix}.png`;
    const up = await creatorSb.storage.from('collection-assets').upload(path, tinyPng(), {
      contentType: 'image/png', upsert: false,
    });
    if (!up.error) pass('creator upload own draft path', path);
    else fail('creator upload own draft path', up.error.message);

    // Creator cannot upload to another user draft
    const other = `creator/${readerId}/draft/steal-${suffix}.png`;
    const steal = await creatorSb.storage.from('collection-assets').upload(other, tinyPng(), {
      contentType: 'image/png', upsert: false,
    });
    if (steal.error) pass('creator denied other creator draft path', steal.error.message);
    else fail('creator denied other creator draft path', 'upload succeeded');
  } else {
    blocked('creator draft upload tests', 'no session');
  }

  async function asAdmin(fn) {
    await client.query('begin');
    try {
      await client.query(`select set_config('request.jwt.claim.sub', $1, true)`, [admin.id]);
      await client.query(`select set_config('request.jwt.claim.role', 'authenticated', true)`);
      await client.query(`set local role authenticated`);
      const out = await fn();
      await client.query('commit');
      return out;
    } catch (e) {
      try { await client.query('rollback'); } catch { /* */ }
      throw e;
    }
  }

  try {
    await asAdmin(() => client.query(`select public.collection_register_asset_validation($1::jsonb)`, [JSON.stringify({
      object_path: `achievements/bad/icon.svg`,
      purpose: 'achievement_icon',
      mime_detected: 'image/svg+xml',
      byte_size: 100,
      width: 64,
      height: 64,
      decode_ok: true,
    })]));
    fail('reject SVG via validation RPC', 'accepted');
  } catch (e) {
    if (String(e.message).includes('SVG') || String(e.message).includes('REJECT')) pass('reject SVG via validation RPC', e.message);
    else fail('reject SVG via validation RPC', e.message);
  }
  try {
    await asAdmin(() => client.query(`select public.collection_register_asset_validation($1::jsonb)`, [JSON.stringify({
      object_path: `../etc/passwd`,
      purpose: 'achievement_icon',
      mime_detected: 'image/png',
      byte_size: 100,
      width: 64,
      height: 64,
      decode_ok: true,
    })]));
    fail('reject path traversal via validation RPC', 'accepted');
  } catch (e) {
    pass('reject path traversal via validation RPC', e.message);
  }
  try {
    const ok = await asAdmin(() => client.query(`select public.collection_register_asset_validation($1::jsonb) j`, [JSON.stringify({
      object_path: `achievements/ok-${suffix}/icon.webp`,
      purpose: 'achievement_icon',
      mime_detected: 'image/webp',
      byte_size: 1200,
      width: 128,
      height: 128,
      decode_ok: true,
      has_alpha: true,
    })]));
    if (ok.rows[0].j.status === 'accepted') pass('accept valid webp validation RPC');
    else fail('accept valid webp validation RPC', ok.rows[0].j);
  } catch (e) {
    fail('accept valid webp validation RPC', e.message);
  }

  // Admin can upload achievements/
  if (admin?.email) {
    await client.query(`update auth.users set encrypted_password=crypt($2, gen_salt('bf')), email_confirmed_at=coalesce(email_confirmed_at,now()) where id=$1::uuid`, [admin.id, 'TwilightPhase1!']);
    const aSign = await adminSb.auth.signInWithPassword({ email: admin.email, password: 'TwilightPhase1!' });
    if (aSign.error) {
      blocked('admin achievements/ upload', aSign.error.message);
    } else {
      const path = `achievements/admin-${suffix}/icon.png`;
      const up = await adminSb.storage.from('collection-assets').upload(path, tinyPng(), { contentType: 'image/png' });
      if (!up.error) pass('admin achievements/ upload', path);
      else fail('admin achievements/ upload', up.error.message);
    }
  }

} catch (e) {
  fail('fatal', e.message);
  console.error(e);
  try { await client.query('rollback'); } catch { /* */ }
} finally {
  const summary = results.reduce((a, r) => { a[r.status] = (a[r.status] || 0) + 1; return a; }, {});
  console.log('\nSUMMARY', summary);
  fs.writeFileSync(outPath, JSON.stringify({ summary, results, at: new Date().toISOString() }, null, 2));
  console.log('Wrote', outPath);
  await client.end();
  process.exitCode = summary.FAIL ? 1 : 0;
}
