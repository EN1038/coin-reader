/**
 * Backfill cover thumbnails + recompress oversized manga pages (prod storage).
 *
 * Usage:
 *   node --env-file=.env.backfill.local backend/scripts/backfill-media-optimize.mjs
 *   node --env-file=.env.backfill.local backend/scripts/backfill-media-optimize.mjs --covers-only
 *   node --env-file=.env.backfill.local backend/scripts/backfill-media-optimize.mjs --pages-only --limit=50
 *
 * Env: SUPABASE_URL (or VITE_SUPABASE_URL) + SUPABASE_SERVICE_ROLE_KEY
 * Uses sharp from web/node_modules.
 */
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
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
const coversOnly = args.has('--covers-only');
const pagesOnly = args.has('--pages-only');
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
const PAGE_MAX_WIDTH = 900;
const PAGE_MAX_BYTES = 900_000;
const PAGE_MIN_QUALITY = 78;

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

async function recompressPage(buf) {
  const img = sharp(buf, { animated: false }).rotate();
  const meta = await img.metadata();
  const width = meta.width || 0;
  const tooWide = width > PAGE_MAX_WIDTH;
  const tooHeavy = buf.length > PAGE_MAX_BYTES;
  if (!tooWide && !tooHeavy) return null;

  let pipeline = sharp(buf).rotate();
  if (tooWide) pipeline = pipeline.resize({ width: PAGE_MAX_WIDTH, withoutEnlargement: true });

  let quality = 82;
  let out = await pipeline.webp({ quality }).toBuffer();
  while (out.length > PAGE_MAX_BYTES && quality > PAGE_MIN_QUALITY) {
    quality -= 4;
    out = await sharp(buf)
      .rotate()
      .resize({ width: Math.min(width || PAGE_MAX_WIDTH, PAGE_MAX_WIDTH), withoutEnlargement: true })
      .webp({ quality })
      .toBuffer();
  }
  if (out.length >= buf.length * 0.98) return null; // not worth rewriting
  return out;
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

async function backfillPages() {
  const pages = await rest(
    `chapter_pages?select=id,chapter_id,storage_path,page_number`
    + `&storage_path=not.is.null&order=created_at.asc&limit=${LIMIT}`,
  );
  let made = 0;
  let skipped = 0;
  let failed = 0;
  for (const p of pages || []) {
    const objectPath = String(p.storage_path || '').trim();
    if (!objectPath) continue;
    try {
      const file = await storageDownload('manga-pages', objectPath);
      if (!file) {
        skipped += 1;
        continue;
      }
      // Skip likely animated / non-image payloads
      if ((file.contentType || '').includes('gif')) {
        skipped += 1;
        continue;
      }
      const out = await recompressPage(file.buf);
      if (!out) {
        skipped += 1;
        continue;
      }
      if (dryRun) {
        console.log('[dry] page', objectPath, `${file.buf.length}→${out.length}`);
      } else {
        await storageUpload('manga-pages', objectPath, out, 'image/webp');
      }
      made += 1;
      console.log('page', made, objectPath, `${file.buf.length}→${out.length}`);
    } catch (e) {
      failed += 1;
      console.error('page fail', objectPath, e.message || e);
    }
  }
  return { made, skipped, failed, total: (pages || []).length };
}

console.log('media optimize', { coversOnly, pagesOnly, dryRun, LIMIT, url });
const summary = {};
if (!pagesOnly) summary.covers = await backfillCovers();
if (!coversOnly) summary.pages = await backfillPages();
console.log(JSON.stringify(summary, null, 2));
