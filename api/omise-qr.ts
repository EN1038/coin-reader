/**
 * Proxy Omise PromptPay QR image (download_uri needs secret auth).
 * GET /api/omise-qr?charge_id=chrg_xxx&t=<access_token>
 */
export const config = { runtime: 'edge' };

import { omiseEnabled, requireEnv } from './_lib/env';
import { extractQrDownloadUri, json, retrieveCharge } from './_lib/omise';
import { supabaseAuthUser, supabaseRpc } from './_lib/supabaseAdmin';

function corsHeaders(req: Request): HeadersInit {
  const origin = req.headers.get('Origin') || '';
  const allow =
    !origin
    || origin.endsWith('stockcomic.com')
    || origin.endsWith('vercel.app')
    || origin.includes('localhost');
  return {
    'Access-Control-Allow-Origin': allow ? origin || '*' : 'https://stockcomic.com',
    'Access-Control-Allow-Methods': 'GET, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
  };
}

export default async function handler(req: Request): Promise<Response> {
  const headers = corsHeaders(req);
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers });
  if (req.method !== 'GET') return json({ ok: false, error: 'METHOD_NOT_ALLOWED' }, 405, headers);
  if (!omiseEnabled()) return json({ ok: false, error: 'OMISE_DISABLED' }, 503, headers);

  const url = new URL(req.url);
  const chargeId = String(url.searchParams.get('charge_id') || '').trim();
  const jwt = (
    req.headers.get('Authorization') || ''
  ).replace(/^Bearer\s+/i, '').trim()
    || String(url.searchParams.get('t') || '').trim();

  if (!jwt) return json({ ok: false, error: 'NO_TOKEN' }, 401, headers);
  if (!chargeId.startsWith('chrg_')) {
    return json({ ok: false, error: 'INVALID_INPUT' }, 400, headers);
  }

  const user = await supabaseAuthUser(jwt);
  if (!user) return json({ ok: false, error: 'AUTH_INVALID' }, 401, headers);

  const owned = await supabaseRpc(
    'omise_payment_by_charge',
    { p_charge_id: chargeId },
    { userJwt: jwt, service: false },
  );
  if (owned.error) {
    // Function not deployed yet — still try after auth
    if (!/Could not find|PGRST202|PGRST125/i.test(owned.error)) {
      return json({ ok: false, error: owned.error }, 500, headers);
    }
  } else if (owned.data == null) {
    return json({ ok: false, error: 'FORBIDDEN' }, 403, headers);
  } else if (typeof owned.data === 'object' && owned.data) {
    const row = owned.data as { user_id?: string };
    if (row.user_id && String(row.user_id) !== user.id) {
      return json({ ok: false, error: 'FORBIDDEN' }, 403, headers);
    }
  }

  let charge;
  try {
    charge = await retrieveCharge(chargeId);
  } catch (e) {
    return json({
      ok: false,
      error: e instanceof Error ? e.message : 'RETRIEVE_FAILED',
    }, 502, headers);
  }

  const uri = extractQrDownloadUri(charge);
  if (!uri) return json({ ok: false, error: 'QR_MISSING' }, 404, headers);

  const secret = requireEnv('OMISE_SECRET_KEY');
  const img = await fetch(uri, {
    headers: {
      Authorization: `Basic ${btoa(`${secret}:`)}`,
      'Omise-Version': '2019-05-29',
    },
    redirect: 'follow',
  });
  if (!img.ok) return json({ ok: false, error: 'QR_FETCH_FAILED' }, 502, headers);

  const buf = await img.arrayBuffer();
  const ct = img.headers.get('content-type') || 'image/png';
  return new Response(buf, {
    status: 200,
    headers: {
      ...headers,
      'Content-Type': ct,
      'Cache-Control': 'private, max-age=60',
    },
  });
}
