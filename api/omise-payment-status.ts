/**
 * Poll Omise top-up payment status for the signed-in user.
 * GET /api/omise-payment-status?payment_id=<uuid>
 * GET /api/omise-payment-status?charge=chrg_...
 * Header: Authorization: Bearer <supabase access token>
 *
 * Ownership: payment must belong to the JWT user (via RPC / gateway_payments).
 */
export const config = { runtime: 'edge' };

import { omiseEnabled } from './_lib/env';
import { json } from './_lib/omise';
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

  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers });
  }

  if (req.method !== 'GET') {
    return json({ ok: false, error: 'METHOD_NOT_ALLOWED' }, 405, headers);
  }

  if (!omiseEnabled()) {
    return json({ ok: false, error: 'OMISE_DISABLED' }, 503, headers);
  }

  const auth = req.headers.get('Authorization') || '';
  const jwt = auth.replace(/^Bearer\s+/i, '').trim();
  if (!jwt) {
    return json({ ok: false, error: 'LOGIN_REQUIRED' }, 401, headers);
  }

  const user = await supabaseAuthUser(jwt);
  if (!user) {
    return json({ ok: false, error: 'LOGIN_REQUIRED' }, 401, headers);
  }

  const url = new URL(req.url);
  const paymentIdParam = String(url.searchParams.get('payment_id') || '').trim();
  const chargeParam = String(url.searchParams.get('charge') || '').trim();

  let paymentId = paymentIdParam;

  if (!paymentId && chargeParam) {
    if (chargeParam.length < 8) {
      return json({ ok: false, error: 'INVALID_INPUT' }, 400, headers);
    }
    const looked = await supabaseRpc(
      'omise_payment_by_charge',
      { p_charge_id: chargeParam },
      { userJwt: jwt, service: false },
    );
    if (looked.error) {
      const status = /LOGIN_REQUIRED|FORBIDDEN/i.test(looked.error) ? 401 : 500;
      return json({ ok: false, error: looked.error }, status, headers);
    }
    if (looked.data == null) {
      // Not owned / unknown — do not leak; UI shows neutral checking
      return json({
        ok: true,
        status: 'checking',
        owned: false,
        provider_charge_id: chargeParam,
      }, 200, headers);
    }
    const row = looked.data as Record<string, unknown>;
    paymentId = String(row.id || '');
  }

  if (!/^[0-9a-f-]{36}$/i.test(paymentId)) {
    return json({ ok: false, error: 'INVALID_INPUT' }, 400, headers);
  }

  const result = await supabaseRpc(
    'omise_get_payment_status',
    { p_payment_id: paymentId },
    { userJwt: jwt, service: false },
  );
  if (result.error) {
    const status = /LOGIN_REQUIRED|FORBIDDEN/i.test(result.error)
      ? 401
      : /NOT_FOUND|INVALID/i.test(result.error)
        ? 404
        : 500;
    return json({ ok: false, error: result.error }, status, headers);
  }

  return json({ ok: true, owned: true, ...(result.data as object) }, 200, headers);
}
