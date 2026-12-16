/**
 * Backfill missing cover .thumb.webp only (does not touch manga-pages).
 *
 * Auth: Authorization: Bearer <CRON_SECRET>
 * Trigger: Vercel Cron (Hobby-safe: several once-daily slots), or manual POST/GET.
 * For faster catch-up, call repeatedly with ?offset= growing, or run the local script.
 *
 * Query:
 *   ?limit=20   (default 20, max 40) — max thumbs written this run
 *   ?offset=N   optional fixed offset; else rotates by cron tick
 */
export const config = { runtime: 'nodejs', maxDuration: 60 };

import sharp from 'sharp';
import { env, supabaseConfig } from './_lib/env.js';

const COVER_THUMB_WIDTH = 360;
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

async function download(bucket: string, objectPath: string): Promise<Buffer | null> {
  const cfg = supabaseConfig();
  const encoded = objectPath.split('/').map(encodeURIComponent).join('/');
  const res = await fetch(`${cfg.url}/storage/v1/object/${bucket}/${encoded}`, {
    headers: { apikey: cfg.service, Authorization: `Bearer ${cfg.service}` },
  });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`download ${bucket}/${objectPath}: ${res.status}`);
  return Buffer.from(await res.arrayBuffer());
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

async function makeCoverThumb(buf: Buffer): Promise<Buffer> {
  return sharp(buf)
    .rotate()
    .resize({ width: COVER_THUMB_WIDTH, withoutEnlargement: true })
    .webp({ quality: 76 })
    .toBuffer();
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
      const thumb = await makeCoverThumb(file);
      await upload('covers', thumbPath, thumb, 'image/webp');
      made += 1;
    } catch (e) {
      failed += 1;
      console.error('[media-optimize] cover', w.id, e);
    }
  }
  return { offset, scanned: (works || []).length, made, skipped, failed };
}

export default async function handler(req: Request): Promise<Response> {
  if (req.method !== 'GET' && req.method !== 'POST') return json(405, { error: 'METHOD_NOT_ALLOWED' });
  if (!authorized(req)) return json(401, { error: 'UNAUTHORIZED' });

  const u = new URL(req.url);
  const mode = (u.searchParams.get('mode') || 'covers').toLowerCase();
  if (mode === 'pages' || mode === 'all') {
    return json(400, {
      error: 'PAGES_DISABLED',
      detail: 'manga-pages backfill is disabled; worker only creates cover .thumb.webp',
    });
  }
  const limit = Math.min(40, Math.max(1, Number(u.searchParams.get('limit') || 20) || 20));
  const offsetParam = u.searchParams.get('offset');
  const explicitOffset = offsetParam != null && offsetParam !== '' ? Number(offsetParam) : null;
  const offset = rotatingOffset(explicitOffset, limit);

  try {
    const covers = await runCovers(limit, offset);
    return json(200, { mode: 'covers', limit, offset, covers });
  } catch (e) {
    console.error('[media-optimize]', e);
    return json(500, { error: 'WORKER_FAILED', detail: e instanceof Error ? e.message : String(e) });
  }
}
