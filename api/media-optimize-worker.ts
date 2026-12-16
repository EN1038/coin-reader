/**
 * Backfill cover .thumb.webp + recompress oversized manga-pages.
 *
 * Auth: Authorization: Bearer <CRON_SECRET>
 * Trigger: Vercel Cron (Hobby-safe: several once-daily slots), or manual POST/GET.
 * For faster catch-up, call repeatedly with ?offset= growing, or run the local script.
 *
 * Query:
 *   ?mode=covers|pages|all   (default all)
 *   ?limit=20                (default 20, max 40) — max writes this run
 *   ?offset=N                optional fixed offset; else rotates by 5-min tick
 */
export const config = { runtime: 'nodejs', maxDuration: 60 };

import sharp from 'sharp';
import { env, supabaseConfig } from './_lib/env.js';

const COVER_THUMB_WIDTH = 360;
const PAGE_MAX_WIDTH = 900;
const PAGE_MAX_BYTES = 900_000;
const PAGE_MIN_QUALITY = 78;
/** How far the rotating cron window walks through the catalog. */
const OFFSET_SPAN = 8000;
const CRON_TICK_MS = 3 * 60 * 60 * 1000;

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });
}

function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function authorized(req: Request): boolean {
  const secret = env('CRON_SECRET');
  if (!secret) return false;
  return safeEqual(req.headers.get('authorization') || '', `Bearer ${secret}`);
}

/** Rotate through older rows so cron does not stick on the newest N forever. */
function rotatingOffset(explicit: number | null, step: number): number {
  if (explicit != null && Number.isFinite(explicit) && explicit >= 0) return Math.floor(explicit);
  const tick = Math.floor(Date.now() / CRON_TICK_MS);
  return (tick * step) % OFFSET_SPAN;
}

async function rest(pathname: string, init: RequestInit = {}): Promise<unknown> {
  const cfg = supabaseConfig();
  const res = await fetch(`${cfg.url}/rest/v1/${pathname}`, {
    ...init,
    headers: {
      apikey: cfg.service,
      Authorization: `Bearer ${cfg.service}`,
      Accept: 'application/json',
      ...(init.headers || {}),
    },
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${res.status} ${pathname}: ${text.slice(0, 200)}`);
  return text ? JSON.parse(text) : null;
}

async function download(bucket: string, objectPath: string): Promise<{ buf: Buffer; contentType: string } | null> {
  const cfg = supabaseConfig();
  const encoded = objectPath.split('/').map(encodeURIComponent).join('/');
  const res = await fetch(`${cfg.url}/storage/v1/object/${bucket}/${encoded}`, {
    headers: { apikey: cfg.service, Authorization: `Bearer ${cfg.service}` },
  });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`download ${bucket}/${objectPath}: ${res.status}`);
  return {
    buf: Buffer.from(await res.arrayBuffer()),
    contentType: res.headers.get('content-type') || 'application/octet-stream',
  };
}

async function upload(bucket: string, objectPath: string, body: Buffer, contentType: string): Promise<void> {
  const cfg = supabaseConfig();
  const encoded = objectPath.split('/').map(encodeURIComponent).join('/');
  const res = await fetch(`${cfg.url}/storage/v1/object/${bucket}/${encoded}`, {
    method: 'POST',
    headers: {
      apikey: cfg.service,
      Authorization: `Bearer ${cfg.service}`,
      'Content-Type': contentType,
      'cache-control': '31536000',
      'x-upsert': 'true',
    },
    body,
  });
  if (!res.ok) throw new Error(`upload ${bucket}/${objectPath}: ${res.status} ${(await res.text()).slice(0, 160)}`);
}

async function exists(bucket: string, objectPath: string): Promise<boolean> {
  const cfg = supabaseConfig();
  const encoded = objectPath.split('/').map(encodeURIComponent).join('/');
  const res = await fetch(`${cfg.url}/storage/v1/object/info/${bucket}/${encoded}`, {
    headers: { apikey: cfg.service, Authorization: `Bearer ${cfg.service}` },
  });
  return res.ok;
}

/** Cheap size probe — skip download when page is already under the byte budget. */
async function contentLength(bucket: string, objectPath: string): Promise<number | null> {
  const cfg = supabaseConfig();
  const encoded = objectPath.split('/').map(encodeURIComponent).join('/');
  const res = await fetch(`${cfg.url}/storage/v1/object/info/${bucket}/${encoded}`, {
    headers: { apikey: cfg.service, Authorization: `Bearer ${cfg.service}` },
  });
  if (!res.ok) return null;
  try {
    const info = (await res.json()) as { metadata?: { size?: number }; size?: number };
    const size = Number(info.metadata?.size ?? info.size);
    return Number.isFinite(size) && size >= 0 ? size : null;
  } catch {
    return null;
  }
}

async function makeCoverThumb(buf: Buffer): Promise<Buffer> {
  return sharp(buf)
    .rotate()
    .resize({ width: COVER_THUMB_WIDTH, withoutEnlargement: true })
    .webp({ quality: 76 })
    .toBuffer();
}

async function recompressPage(buf: Buffer): Promise<Buffer | null> {
  const meta = await sharp(buf, { animated: false }).metadata();
  const width = meta.width || 0;
  if (width <= PAGE_MAX_WIDTH && buf.length <= PAGE_MAX_BYTES) return null;

  let quality = 82;
  let out = await sharp(buf)
    .rotate()
    .resize({ width: PAGE_MAX_WIDTH, withoutEnlargement: true })
    .webp({ quality })
    .toBuffer();
  while (out.length > PAGE_MAX_BYTES && quality > PAGE_MIN_QUALITY) {
    quality -= 4;
    out = await sharp(buf)
      .rotate()
      .resize({ width: PAGE_MAX_WIDTH, withoutEnlargement: true })
      .webp({ quality })
      .toBuffer();
  }
  // Only rewrite when clearly smaller (egress / reader win).
  if (out.length >= buf.length * 0.98) return null;
  return out;
}

async function runCovers(limit: number, offset: number) {
  // Scan a wider window than write budget so we skip past covers that already have thumbs.
  const scan = Math.min(200, Math.max(limit * 8, 40));
  const works = (await rest(
    `works?select=id,cover_path&status=eq.published&deleted_at=is.null&cover_path=not.is.null`
      + `&order=published_at.asc&offset=${offset}&limit=${scan}`,
  )) as Array<{ id: string; cover_path: string }>;
  let made = 0;
  let skipped = 0;
  let failed = 0;
  for (const w of works || []) {
    if (made >= limit) break;
    const coverPath = String(w.cover_path || '').trim();
    if (!coverPath) continue;
    const thumbPath = `${coverPath}.thumb.webp`;
    try {
      if (await exists('covers', thumbPath) || await exists('covers', `${coverPath}.thumb.jpg`)) {
        skipped += 1;
        continue;
      }
      const file = await download('covers', coverPath);
      if (!file) {
        skipped += 1;
        continue;
      }
      const thumb = await makeCoverThumb(file.buf);
      await upload('covers', thumbPath, thumb, 'image/webp');
      made += 1;
    } catch (e) {
      failed += 1;
      console.error('[media-optimize] cover', w.id, e);
    }
  }
  return { offset, scanned: (works || []).length, made, skipped, failed };
}

async function runPages(limit: number, offset: number) {
  const scan = Math.min(200, Math.max(limit * 8, 40));
  const pages = (await rest(
    `chapter_pages?select=id,storage_path&storage_path=not.is.null`
      + `&order=created_at.asc&offset=${offset}&limit=${scan}`,
  )) as Array<{ id: string; storage_path: string }>;
  let made = 0;
  let skipped = 0;
  let failed = 0;
  for (const p of pages || []) {
    if (made >= limit) break;
    const objectPath = String(p.storage_path || '').trim();
    if (!objectPath) continue;
    try {
      const size = await contentLength('manga-pages', objectPath);
      // Under byte budget → almost certainly already optimized (new uploads are ≤900k).
      // Skip download to save time/egress; rare wide-but-light files stay as-is.
      if (size != null && size <= PAGE_MAX_BYTES) {
        skipped += 1;
        continue;
      }
      const file = await download('manga-pages', objectPath);
      if (!file) {
        skipped += 1;
        continue;
      }
      if ((file.contentType || '').includes('gif')) {
        skipped += 1;
        continue;
      }
      const out = await recompressPage(file.buf);
      if (!out) {
        skipped += 1;
        continue;
      }
      await upload('manga-pages', objectPath, out, 'image/webp');
      made += 1;
    } catch (e) {
      failed += 1;
      console.error('[media-optimize] page', objectPath, e);
    }
  }
  return { offset, scanned: (pages || []).length, made, skipped, failed };
}

export default async function handler(req: Request): Promise<Response> {
  if (req.method !== 'GET' && req.method !== 'POST') return json(405, { error: 'METHOD_NOT_ALLOWED' });
  if (!authorized(req)) return json(401, { error: 'UNAUTHORIZED' });

  const u = new URL(req.url);
  const mode = (u.searchParams.get('mode') || 'all').toLowerCase();
  const limit = Math.min(40, Math.max(1, Number(u.searchParams.get('limit') || 20) || 20));
  const offsetParam = u.searchParams.get('offset');
  const explicitOffset = offsetParam != null && offsetParam !== '' ? Number(offsetParam) : null;
  const offset = rotatingOffset(explicitOffset, limit);

  try {
    const out: Record<string, unknown> = { mode, limit, offset };
    if (mode === 'covers' || mode === 'all') out.covers = await runCovers(limit, offset);
    if (mode === 'pages' || mode === 'all') out.pages = await runPages(limit, offset);
    return json(200, out);
  } catch (e) {
    console.error('[media-optimize]', e);
    return json(500, { error: 'WORKER_FAILED', detail: e instanceof Error ? e.message : String(e) });
  }
}
