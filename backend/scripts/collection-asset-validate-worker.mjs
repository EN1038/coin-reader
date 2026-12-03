/**
 * Server-side collection asset validation worker.
 * Downloads real bytes from Storage (admin session), inspects magic/dims/size,
 * then calls collection_server_accept_asset_validation.
 *
 *   node backend/scripts/collection-asset-validate-worker.mjs
 *   node backend/scripts/collection-asset-validate-worker.mjs --loop --interval=15000
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const require = createRequire(path.join(root, 'web/package.json'));
const { createClient } = require('@supabase/supabase-js');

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

const loop = process.argv.includes('--loop');
const interval = Number((process.argv.find((a) => a.startsWith('--interval=')) || '--interval=15000').split('=')[1]);
const url = process.env.VITE_SUPABASE_URL;
const anon = process.env.VITE_SUPABASE_ANON_KEY;
const ADMIN_PASSWORD = process.env.PHASE1_ADMIN_PASSWORD || 'TwilightPhase1!';

function sniff(buf) {
  if (buf.length >= 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return 'image/png';
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (
    buf.length >= 12 && buf[0] === 0x52 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x46
    && buf[8] === 0x57 && buf[9] === 0x45 && buf[10] === 0x42 && buf[11] === 0x50
  ) return 'image/webp';
  return null;
}

function pngSize(buf) {
  if (buf.length < 24) return null;
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}

function jpegSize(buf) {
  let i = 2;
  while (i + 9 < buf.length) {
    if (buf[i] !== 0xff) break;
    const marker = buf[i + 1];
    const len = buf.readUInt16BE(i + 2);
    if (marker >= 0xc0 && marker <= 0xc3) {
      return { height: buf.readUInt16BE(i + 5), width: buf.readUInt16BE(i + 7) };
    }
    i += 2 + len;
  }
  return null;
}

function webpSize(buf) {
  if (buf.length > 30 && buf.toString('ascii', 12, 16) === 'VP8X') {
    const w = 1 + buf[24] + (buf[25] << 8) + (buf[26] << 16);
    const h = 1 + buf[27] + (buf[28] << 8) + (buf[29] << 16);
    return { width: w, height: h };
  }
  if (buf.length > 30 && buf.toString('ascii', 12, 16) === 'VP8 ') {
    const w = buf.readUInt16LE(26) & 0x3fff;
    const h = buf.readUInt16LE(28) & 0x3fff;
    return { width: w, height: h };
  }
  return null;
}

async function once() {
  const db = new pg.Client({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });
  await db.connect();
  try {
    const pending = await db.query(`
      select object_path, purpose from public.collection_asset_validations
      where status in ('pending_server', 'pending_client', 'pending')
        and coalesce(server_verified, false) = false
      order by created_at asc
      limit 40
    `);
    if (!pending.rows.length) {
      console.log(JSON.stringify({ ok: true, processed: 0 }));
      return;
    }

    const admin = (await db.query(`
      select p.id::text, p.email
      from public.app_admins a
      join public.profiles p on p.id = a.user_id
      where a.role = 'superadmin'
      order by a.created_at
      limit 1
    `)).rows[0];
    if (!admin) throw new Error('NO_ADMIN');

    const sb = createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false } });
    const { error: signErr } = await sb.auth.signInWithPassword({ email: admin.email, password: ADMIN_PASSWORD });
    if (signErr) throw signErr;

    let ok = 0;
    let fail = 0;
    for (const row of pending.rows) {
      const objectPath = row.object_path;
      try {
        if (objectPath.includes('..') || objectPath.startsWith('/')) throw new Error('PATH_TRAVERSAL');
        const { data, error } = await sb.storage.from('collection-assets').download(objectPath);
        if (error || !data) throw new Error(error?.message || 'DOWNLOAD_FAILED');
        const ab = Buffer.from(await data.arrayBuffer());
        if (ab.length <= 0 || ab.length > 5_242_880) throw new Error('SIZE_INVALID');
        const mime = sniff(ab);
        if (!mime) throw new Error('MAGIC_REJECTED');
        let dims = null;
        if (mime === 'image/png') dims = pngSize(ab);
        else if (mime === 'image/jpeg') dims = jpegSize(ab);
        else dims = webpSize(ab);
        if (!dims || dims.width < 16 || dims.height < 16) throw new Error('DIMENSIONS_INVALID');
        if (dims.width * dims.height > 4096 * 4096) throw new Error('DIMENSIONS_TOO_LARGE');
        const sha = crypto.createHash('sha256').update(ab).digest('hex');
        const hasAlpha = mime === 'image/png' || mime === 'image/webp';

        await db.query('begin');
        await db.query(`select set_config('request.jwt.claim.sub', $1, true)`, [admin.id]);
        await db.query(`select set_config('request.jwt.claim.role', 'authenticated', true)`);
        await db.query(`set local role authenticated`);
        const r = await db.query(
          `select public.collection_server_accept_asset_validation($1::text, $2::jsonb) j`,
          [objectPath, JSON.stringify({
            mime_detected: mime,
            byte_size: ab.length,
            width: dims.width,
            height: dims.height,
            has_alpha: hasAlpha,
            content_sha256: sha,
            decode_ok: true,
            purpose: row.purpose || 'collection_item',
          })],
        );
        await db.query('commit');
        ok += 1;
        console.log(JSON.stringify({ path: objectPath, status: 'accepted', result: r.rows[0].j }));
      } catch (e) {
        fail += 1;
        try { await db.query('rollback'); } catch { /* */ }
        await db.query(`
          update public.collection_asset_validations
          set status = 'rejected', reject_reason = $2, validated_at = now()
          where object_path = $1
        `, [objectPath, String(e.message || e).slice(0, 200)]);
        console.log(JSON.stringify({ path: objectPath, status: 'rejected', error: String(e.message || e) }));
      }
    }
    console.log(JSON.stringify({ ok: true, processed: ok, failed: fail }));
  } finally {
    await db.end();
  }
}

if (loop) {
  console.log(JSON.stringify({ mode: 'loop', interval_ms: interval }));
  for (;;) {
    try { await once(); } catch (e) { console.error(JSON.stringify({ ok: false, error: String(e.message || e) })); }
    await new Promise((r) => setTimeout(r, interval));
  }
} else {
  await once();
}
