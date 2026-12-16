/**
 * Backfill missing cover .thumb.webp only (does not touch manga-pages).
 *
 * Usage:
 *   node --env-file=.env.backfill.local backend/scripts/backfill-media-optimize.mjs
 *   node --env-file=.env.backfill.local backend/scripts/backfill-media-optimize.mjs --dry-run
 *   node --env-file=.env.backfill.local backend/scripts/backfill-media-optimize.mjs --limit=50
 *
 * Env: SUPABASE_URL (or VITE_SUPABASE_URL) + SUPABASE_SERVICE_ROLE_KEY
 * Uses sharp from api/ (preferred) or web/node_modules.
 */
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const sharpPkg = [
  path.join(root, 'api/package.json'),
  path.join(root, 'web/package.json'),
].find((p) => {
  try {
    createRequire(p).resolve('sharp');
    return true;
  } catch {
    return false;
  }
});
if (!sharpPkg) {
  console.error('MISSING: sharp (run npm install --prefix api)');
  process.exit(1);
}
const sharp = createRequire(sharpPkg)('sharp');

const args = new Set(process.argv.slice(2));
if (args.has('--pages-only') || args.has('--pages')) {
  console.error('REFUSED: manga-pages backfill is disabled. This script only creates cover .thumb.webp.');
  process.exit(1);
}
const dryRun = args.has('--dry-run');
const limitArg = [...args].find((a) => a.startsWith('--limit='));
const LIMIT = limitArg ? Number(limitArg.split('=')[1]) || 200 : 200;

const url = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').replace(/\/+$/, '');
const key = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
if (!url || !key) {
  console.error('MISSING_ENV: SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY');
  process.exit(1);
}

const headers = {
  apikey: key,
  Authorization: `Bearer ${key}`,
};

const COVER_THUMB_WIDTH = 360;

async function rest(pathname, init = {}) {
  const res = await fetch(`${url}/rest/v1/${pathname}`, {
    ...init,
    headers: {
      ...headers,
      Accept: 'application/json',
      ...(init.headers || {}),
    },
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${res.status} ${pathname}: ${text.slice(0, 240)}`);
  return text ? JSON.parse(text) : null;
}

async function storageDownload(bucket, objectPath) {
  const encoded = objectPath.split('/').map(encodeURIComponent).join('/');
  const res = await fetch(`${url}/storage/v1/object/${bucket}/${encoded}`, { headers });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`download ${bucket}/${objectPath}: ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  return { buf, contentType: res.headers.get('content-type') || 'application/octet-stream' };
}

async function storageUpload(bucket, objectPath, body, contentType) {
  const encoded = objectPath.split('/').map(encodeURIComponent).join('/');
  const res = await fetch(`${url}/storage/v1/object/${bucket}/${encoded}`, {
    method: 'POST',
    headers: {
      ...headers,
      'Content-Type': contentType,
      'cache-control': '31536000',
      'x-upsert': 'true',
    },
    body,
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`upload ${bucket}/${objectPath}: ${res.status} ${text.slice(0, 200)}`);
  }
}

async function storageExists(bucket, objectPath) {
  const encoded = objectPath.split('/').map(encodeURIComponent).join('/');
  const res = await fetch(`${url}/storage/v1/object/info/${bucket}/${encoded}`, { headers });
  return res.ok;
}

async function makeCoverThumb(buf) {
  return sharp(buf)
    .rotate()
    .resize({ width: COVER_THUMB_WIDTH, withoutEnlargement: true })
    .webp({ quality: 76 })
    .toBuffer();
}

async function backfillCovers() {
  const works = await rest(
    `works?select=id,title,cover_path,status,rating,deleted_at`
    + `&status=eq.published&deleted_at=is.null&cover_path=not.is.null`
    + `&order=published_at.asc&limit=${LIMIT}`,
  );
  let made = 0;
  let skipped = 0;
  let failed = 0;
  for (const w of works || []) {
    const coverPath = String(w.cover_path || '').trim();
    if (!coverPath) continue;
    const thumbPath = `${coverPath}.thumb.webp`;
    try {
      if (await storageExists('covers', thumbPath) || await storageExists('covers', `${coverPath}.thumb.jpg`)) {
        skipped += 1;
        continue;
      }
      const file = await storageDownload('covers', coverPath);
      if (!file) {
        skipped += 1;
        continue;
      }
      const thumb = await makeCoverThumb(file.buf);
      if (dryRun) {
        console.log('[dry] cover thumb', w.id, coverPath, `${file.buf.length}→${thumb.length}`);
      } else {
        await storageUpload('covers', thumbPath, thumb, 'image/webp');
      }
      made += 1;
      console.log('cover thumb', made, w.title || w.id);
    } catch (e) {
      failed += 1;
      console.error('cover fail', w.id, e.message || e);
    }
  }
  return { made, skipped, failed, total: (works || []).length };
}

console.log('media optimize covers-only', { dryRun, LIMIT, url });
const summary = { covers: await backfillCovers() };
console.log(JSON.stringify(summary, null, 2));
