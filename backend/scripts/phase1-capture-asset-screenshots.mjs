/**
 * Re-equip latest final assets on admin profile and download signed previews for the final report.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import pg from 'pg';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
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

const outDir = path.join(root, 'docs/twilight-phase1-screenshots');
fs.mkdirSync(outDir, { recursive: true });

const client = new pg.Client({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });
await client.connect();
await client.query('reset role');

const admin = (await client.query(`
  select u.id::text id, u.email from auth.users u
  join public.app_admins a on a.user_id=u.id
  where a.role='superadmin' limit 1
`)).rows[0];

const frame = (await client.query(`
  select id, slug, preview_object_path, thumbnail_object_path, asset_object_path
  from public.collection_items
  where slug like 'final-frame-%' and asset_status='equippable'
  order by created_at desc limit 1
`)).rows[0];
const bg = (await client.query(`
  select id, slug, preview_object_path, thumbnail_object_path, asset_object_path
  from public.collection_items
  where slug like 'final-bg-%' and asset_status='equippable'
  order by created_at desc limit 1
`)).rows[0];

if (!frame || !bg) throw new Error('missing final frame/bg items');

await client.query(`select set_config('request.jwt.claim.sub', $1, false)`, [admin.id]);
await client.query(`select set_config('request.jwt.claim.role', 'authenticated', false)`);
await client.query(`set role authenticated`);

await client.query(`select public.collection_grant_item($1::uuid,$2::uuid,'admin_manual',$3,'screenshot grant',$4::uuid,false)`, [
  admin.id, frame.id, `shot-frame-${Date.now()}`, crypto.randomUUID(),
]);
await client.query(`select public.collection_grant_item($1::uuid,$2::uuid,'admin_manual',$3,'screenshot grant',$4::uuid,false)`, [
  admin.id, bg.id, `shot-bg-${Date.now()}`, crypto.randomUUID(),
]);
await client.query(`select public.collection_equip_item($1::uuid)`, [frame.id]);
await client.query(`select public.collection_equip_item($1::uuid)`, [bg.id]);

const eq = (await client.query(`select public.collection_get_equipment() j`)).rows[0].j;
const pub = (await client.query(`select public.collection_get_public_equipment($1::uuid) j`, [admin.id])).rows[0].j;
console.log('equipped', eq);
console.log('public', pub);

const sb = createClient(process.env.VITE_SUPABASE_URL, process.env.VITE_SUPABASE_ANON_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const password = process.env.PHASE1_ADMIN_PASSWORD || 'TwilightPhase1!';
const { error } = await sb.auth.signInWithPassword({ email: admin.email, password });
if (error) throw error;

const paths = [frame.preview_object_path, frame.thumbnail_object_path, bg.preview_object_path, bg.thumbnail_object_path].filter(Boolean);
const { data: signed, error: signErr } = await sb.storage.from('collection-assets').createSignedUrls(paths, 3600);
if (signErr) throw signErr;

const mapping = [
  ['final-frame-preview.png', frame.preview_object_path],
  ['final-frame-thumb.png', frame.thumbnail_object_path],
  ['final-bg-preview.png', bg.preview_object_path],
  ['final-bg-thumb.png', bg.thumbnail_object_path],
];

for (const [name, objectPath] of mapping) {
  const row = signed.find((s) => s.path === objectPath || s.signedUrl?.includes(encodeURIComponent(objectPath.split('/').pop())));
  // createSignedUrls returns path in data[].path in supabase-js v2
  const hit = signed.find((s) => (s.path || s.name) === objectPath) || signed[mapping.findIndex((m) => m[1] === objectPath)];
  const url = hit?.signedUrl;
  if (!url) {
    console.warn('no signed url for', objectPath, signed);
    continue;
  }
  const resp = await fetch(url);
  const buf = Buffer.from(await resp.arrayBuffer());
  const out = path.join(outDir, name);
  fs.writeFileSync(out, buf);
  console.log('wrote', out, buf.length, resp.status);
}

// Also copy original generated assets as evidence
for (const f of ['test-profile-frame.png', 'test-profile-background.png']) {
  fs.copyFileSync(path.join(root, 'docs/twilight-phase1-assets', f), path.join(outDir, f));
}

fs.writeFileSync(path.join(outDir, 'final-equipped-meta.json'), JSON.stringify({ admin: admin.email, frame, bg, eq, pub }, null, 2));
await sb.auth.signOut();
await client.end();
console.log('done');
