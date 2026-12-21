/**
 * Reconcile a pending top-up with Beam when the webhook is late or missing.
 * POST { payment_id }  Authorization: Bearer <user jwt>
 */
export const config = { runtime: 'edge' };

import { beamEnabled } from './_lib/env';
import {
  beamChargeMatchesPayment,
  isBeamChargeSuccessful,
  json,
  retrieveCharge,
} from './_lib/beam';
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
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
  };
}

export default async function handler(req: Request): Promise<Response> {
  const headers = corsHeaders(req);
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers });
  if (req.method !== 'POST') return json({ ok: false, error: 'METHOD_NOT_ALLOWED' }, 405, headers);
  if (!beamEnabled()) return json({ ok: false, error: 'BEAM_DISABLED' }, 503, headers);

  const jwt = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '').trim();
  if (!jwt) return json({ ok: false, error: 'NO_TOKEN' }, 401, headers);
  const user = await supabaseAuthUser(jwt);
  if (!user) return json({ ok: false, error: 'AUTH_INVALID' }, 401, headers);

  let body: { payment_id?: string };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return json({ ok: false, error: 'INVALID_JSON' }, 400, headers);
  }
  const paymentId = String(body.payment_id || '').trim();
  if (!/^[0-9a-f-]{36}$/i.test(paymentId)) {
    return json({ ok: false, error: 'INVALID_INPUT' }, 400, headers);
  }

  const looked = await supabaseRpc(
    'gateway_get_my_payment',
    { p_payment_id: paymentId },
    { userJwt: jwt, service: false },
  );
  if (looked.error) return json({ ok: false, error: looked.error }, 500, headers);
  if (looked.data == null) return json({ ok: false, error: 'PAYMENT_NOT_FOUND' }, 404, headers);

  const row = looked.data as Record<string, unknown>;
  if (String(row.user_id) !== user.id) return json({ ok: false, error: 'FORBIDDEN' }, 403, headers);
  if (String(row.status) === 'successful') {
    return json({ ok: true, status: 'successful', replayed: true }, 200, headers);
  }
  if (String(row.status) !== 'pending') {
    return json({ ok: true, status: String(row.status) }, 200, headers);
  }

  const chargeId = row.provider_charge_id ? String(row.provider_charge_id) : '';
  if (!chargeId) return json({ ok: false, error: 'CHARGE_NOT_ATTACHED' }, 409, headers);

  let charge;
  try {
    charge = await retrieveCharge(chargeId);
  } catch (e) {
    return json({
      ok: false,
      error: e instanceof Error ? e.message : 'RETRIEVE_FAILED',
    }, 502, headers);
  }

  if (String(charge.status || '').toUpperCase() === 'FAILED') {
    await supabaseRpc(
      'gateway_mark_topup_failed',
      { p_charge_id: chargeId, p_event_id: `beam-sync:${chargeId}:failed`, p_status: 'failed' },
      { service: true },
    );
    return json({ ok: true, status: 'failed', charge_id: chargeId }, 200, headers);
  }

  if (!isBeamChargeSuccessful(charge)) {
    return json({
      ok: true,
      status: 'pending',
      beam_status: charge.status || 'PENDING',
      charge_id: chargeId,
    }, 200, headers);
  }

  if (!beamChargeMatchesPayment(charge, { ...row, id: paymentId })) {
    return json({ ok: false, error: 'AMOUNT_MISMATCH' }, 400, headers);
  }

  const completed = await supabaseRpc(
    'gateway_complete_topup',
    {
      p_charge_id: chargeId,
      p_event_id: `beam-sync:${chargeId}`,
      p_amount_satang: Number(charge.amount),
      p_currency: String(charge.currency || 'THB').toUpperCase(),
    },
    { service: true },
  );
  if (completed.error) {
    return json({ ok: false, error: completed.error, detail: 'complete' }, 500, headers);
  }
  return json({
    ok: true,
    status: 'successful',
    charge_id: chargeId,
    result: completed.data,
  }, 200, headers);
}
