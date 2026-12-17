/** Cacheable cover preview for published, non-adult works only. Draft and 18+ covers stay private. */
import { coverMediaUrl, mediaBaseOnly } from './_lib/mediaSign';

export const config = { runtime: 'edge' };

type CoverWork = { cover_path: string | null; status: string; rating: string; deleted_at: string | null };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function storageConfig(): { url: string; key: string } | null {
  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  const key = process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY;
  return url && key ? { url: url.replace(/\/+$/, ''), key } : null;
}

async function signedObject(cfg: { url: string; key: string }, path: string): Promise<Response | null> {
  const encoded = path.split('/').map(encodeURIComponent).join('/');
  const sign = await fetch(`${cfg.url}/storage/v1/object/sign/covers/${encoded}`, {
    method: 'POST',
    headers: { apikey: cfg.key, Authorization: `Bearer ${cfg.key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ expiresIn: 60 }),
  });
  if (!sign.ok) return null;
  const payload = (await sign.json()) as { signedURL?: string; signedUrl?: string };
  const signed = payload.signedURL || payload.signedUrl;
  if (!signed) return null;
  const url = /^https?:\/\//i.test(signed)
    ? new URL(signed)
    : new URL(signed.startsWith('/storage/v1/') ? signed : `/storage/v1${signed.startsWith('/') ? signed : `/${signed}`}`, cfg.url);
  if (url.origin !== new URL(cfg.url).origin) return null;
  const image = await fetch(url);
  return image.ok ? image : null;
}

export default async function handler(request: Request): Promise<Response> {
  if (request.method !== 'GET') return new Response(null, { status: 405 });
  const id = new URL(request.url).searchParams.get('work') || '';
  if (!UUID.test(id)) return new Response(null, { status: 400 });
  const cfg = storageConfig();
  if (!cfg) return new Response(null, { status: 503 });

  const workRes = await fetch(
    `${cfg.url}/rest/v1/works?id=eq.${id}&status=eq.published&deleted_at=is.null&select=cover_path,status,rating,deleted_at&limit=1`,
    { headers: { apikey: cfg.key, Authorization: `Bearer ${cfg.key}`, Accept: 'application/json' } },
  );
  if (!workRes.ok) return new Response(null, { status: 502 });
  const [work] = (await workRes.json()) as CoverWork[];
  if (!work?.cover_path || work.status !== 'published' || work.rating === '18+' || work.deleted_at) {
    return new Response(null, { status: 404, headers: { 'Cache-Control': 'no-store' } });
  }

  // Prefer R2 media Worker (302) so browsers fetch bytes from Cloudflare, not Supabase.
  const mediaBase = mediaBaseOnly();
  if (mediaBase) {
    for (const candidate of [`${work.cover_path}.thumb.webp`, `${work.cover_path}.thumb.jpg`, work.cover_path]) {
      const target = coverMediaUrl(mediaBase, candidate);
      if (!target) continue;
      const probe = await fetch(target, { method: 'HEAD' });
      if (probe.ok) {
        return new Response(null, {
          status: 302,
          headers: {
            Location: target,
            'Cache-Control': 'public, max-age=300, s-maxage=300',
          },
        });
      }
    }
  }

  // Fallback: signed Supabase object (legacy / media Worker not ready).
  const image = await signedObject(cfg, `${work.cover_path}.thumb.webp`)
    || await signedObject(cfg, `${work.cover_path}.thumb.jpg`)
    || await signedObject(cfg, work.cover_path);
  if (!image) return new Response(null, { status: 404, headers: { 'Cache-Control': 'no-store' } });

  return new Response(image.body, {
    status: 200,
    headers: {
      'Content-Type': image.headers.get('content-type') || 'image/webp',
      'Cache-Control': 'public, max-age=300, s-maxage=300',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
