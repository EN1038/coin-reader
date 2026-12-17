/**
 * stockcomic-media — serve covers + manga pages from R2.
 * On miss: pull once from Supabase Storage (service role), write to R2, then serve.
 *
 * Routes:
 *   GET /covers/<path>              public covers (catalog)
 *   GET /pages/<path>?exp=&sig=     private pages (HMAC required)
 */

const encoder = new TextEncoder();

function bad(status, msg) {
  return new Response(msg, { status, headers: { 'Cache-Control': 'no-store' } });
}

function okImage(obj, cacheControl) {
  const headers = new Headers();
  headers.set('Cache-Control', cacheControl);
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('Access-Control-Allow-Origin', '*');
  if (obj.httpMetadata?.contentType) headers.set('Content-Type', obj.httpMetadata.contentType);
  else headers.set('Content-Type', 'application/octet-stream');
  if (obj.httpEtag) headers.set('ETag', obj.httpEtag);
  return new Response(obj.body, { status: 200, headers });
}

function normalizeKey(raw) {
  const key = decodeURIComponent(String(raw || '')).replace(/^\/+/, '');
  if (!key || key.includes('..') || key.length > 512) return null;
  return key;
}

async function hmacHex(secret, message) {
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const sig = await crypto.subtle.sign('HMAC', key, encoder.encode(message));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function timingSafeEqual(a, b) {
  if (a.length !== b.length) return false;
  let out = 0;
  for (let i = 0; i < a.length; i += 1) out |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return out === 0;
}

async function verifyPageSig(env, key, exp, sig) {
  const secret = env.MEDIA_SIGNING_SECRET;
  if (!secret || !exp || !sig) return false;
  const expNum = Number(exp);
  if (!Number.isFinite(expNum) || expNum * 1000 < Date.now()) return false;
  if (expNum * 1000 > Date.now() + 60 * 60 * 1000) return false; // reject absurd future
  const expected = await hmacHex(secret, `pages:${expNum}:${key}`);
  return timingSafeEqual(expected, String(sig).toLowerCase());
}

async function fetchSupabaseObject(env, bucket, key) {
  const base = String(env.SUPABASE_URL || '').replace(/\/+$/, '');
  const service = env.SUPABASE_SERVICE_ROLE_KEY;
  if (!base || !service) return null;
  const encoded = key.split('/').map(encodeURIComponent).join('/');
  const res = await fetch(`${base}/storage/v1/object/${bucket}/${encoded}`, {
    headers: {
      apikey: service,
      Authorization: `Bearer ${service}`,
    },
  });
  if (!res.ok) return null;
  const contentType = res.headers.get('content-type') || 'application/octet-stream';
  const bytes = await res.arrayBuffer();
  return { bytes, contentType };
}

async function getOrMigrate(env, r2, supabaseBucket, key) {
  const hit = await r2.get(key);
  if (hit) return hit;
  const migrated = await fetchSupabaseObject(env, supabaseBucket, key);
  if (!migrated) return null;
  await r2.put(key, migrated.bytes, {
    httpMetadata: { contentType: migrated.contentType },
  });
  return r2.get(key);
}

export default {
  async fetch(request, env) {
    if (request.method === 'OPTIONS') {
      return new Response(null, {
        status: 204,
        headers: {
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
          'Access-Control-Allow-Headers': '*',
          'Access-Control-Max-Age': '86400',
        },
      });
    }
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return bad(405, 'METHOD_NOT_ALLOWED');
    }

    const url = new URL(request.url);
    const parts = url.pathname.replace(/^\/+/, '').split('/');
    const kind = parts.shift();
    const key = normalizeKey(parts.join('/'));
    if (!key || (kind !== 'covers' && kind !== 'pages')) return bad(404, 'NOT_FOUND');

    if (kind === 'covers') {
      let obj = await getOrMigrate(env, env.COVERS, 'covers', key);
      // Catalog often asks for .thumb.webp; fall back to full cover if thumb missing.
      if (!obj && key.endsWith('.thumb.webp')) {
        obj = await getOrMigrate(env, env.COVERS, 'covers', key.slice(0, -'.thumb.webp'.length));
      } else if (!obj && key.endsWith('.thumb.jpg')) {
        obj = await getOrMigrate(env, env.COVERS, 'covers', key.slice(0, -'.thumb.jpg'.length));
      }
      if (!obj) return bad(404, 'NOT_FOUND');
      if (request.method === 'HEAD') {
        return new Response(null, {
          status: 200,
          headers: {
            'Content-Type': obj.httpMetadata?.contentType || 'application/octet-stream',
            'Cache-Control': 'public, max-age=86400, s-maxage=86400',
            'Access-Control-Allow-Origin': '*',
          },
        });
      }
      return okImage(obj, 'public, max-age=86400, s-maxage=86400');
    }

    // pages — HMAC required
    const ok = await verifyPageSig(env, key, url.searchParams.get('exp'), url.searchParams.get('sig'));
    if (!ok) return bad(403, 'FORBIDDEN');
    const obj = await getOrMigrate(env, env.MANGA, 'manga-pages', key);
    if (!obj) return bad(404, 'NOT_FOUND');
    if (request.method === 'HEAD') {
      return new Response(null, {
        status: 200,
        headers: {
          'Content-Type': obj.httpMetadata?.contentType || 'application/octet-stream',
          'Cache-Control': 'private, max-age=300',
          'Access-Control-Allow-Origin': '*',
        },
      });
    }
    return okImage(obj, 'private, max-age=300');
  },
};
