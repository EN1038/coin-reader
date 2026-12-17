/**
 * After unlock, return short-lived R2 Worker URLs for manga pages.
 * Keeps MEDIA_SIGNING_SECRET off the client bundle.
 */
import { mediaConfig, signPageUrl } from './_lib/mediaSign';

export const config = { runtime: 'edge' };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
    },
  });
}

export default async function handler(request: Request): Promise<Response> {
  if (request.method !== 'POST') return json(405, { error: 'METHOD_NOT_ALLOWED' });
  const cfg = mediaConfig();
  if (!cfg) return json(503, { error: 'MEDIA_NOT_CONFIGURED' });

  const auth = request.headers.get('Authorization') || '';
  if (!auth.startsWith('Bearer ')) return json(401, { error: 'LOGIN_REQUIRED' });
  const token = auth.slice(7);

  let chapterId = '';
  try {
    const body = (await request.json()) as { chapter_id?: string };
    chapterId = String(body.chapter_id || '');
  } catch {
    return json(400, { error: 'INVALID_JSON' });
  }
  if (!UUID.test(chapterId)) return json(400, { error: 'INVALID_CHAPTER' });

  const headers = {
    apikey: cfg.anonKey,
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
    Prefer: 'return=representation',
  };

  // Entitlement: same gate as client `can_read_chapter`.
  const unlockRes = await fetch(`${cfg.supabaseUrl}/rest/v1/rpc/can_read_chapter`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ p_chapter: chapterId }),
  });
  if (unlockRes.status === 401) return json(401, { error: 'LOGIN_REQUIRED' });
  if (!unlockRes.ok) return json(502, { error: 'UNLOCK_CHECK_FAILED' });
  const unlocked = await unlockRes.json();
  if (unlocked !== true) return json(403, { error: 'FORBIDDEN' });

  const pagesRes = await fetch(
    `${cfg.supabaseUrl}/rest/v1/chapter_pages?chapter_id=eq.${chapterId}&select=storage_path,page_number&order=page_number.asc`,
    { headers: { apikey: cfg.anonKey, Authorization: `Bearer ${token}`, Accept: 'application/json' } },
  );
  if (!pagesRes.ok) return json(502, { error: 'PAGES_QUERY_FAILED' });
  const rows = (await pagesRes.json()) as Array<{ storage_path: string; page_number: number }>;
  if (!rows.length) return json(404, { error: 'NOT_FOUND' });

  const TTL = 300;
  const pages = [];
  for (const row of rows) {
    const path = String(row.storage_path || '');
    if (!path) return json(500, { error: 'MISSING_PATH' });
    pages.push({
      page_number: Number(row.page_number),
      url: await signPageUrl(cfg.base, cfg.secret, path, TTL),
      expires_in: TTL,
      watermarked: false,
    });
  }
  return json(200, { pages });
}
