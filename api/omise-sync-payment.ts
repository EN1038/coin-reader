/**
 * Reconcile a pending top-up with Omise (for test Mark as successful + missed webhooks).
 * POST { payment_id }  Authorization: Bearer <user jwt>
 *
 * Credits Gold only via service_role omise_complete_topup AFTER Omise retrieve
 * confirms successful+paid and amount/currency match the owned gateway_payments row.
 */
export const config = { runtime: 'edge' };

import { omiseEnabled } from './_lib/env';
import {
  chargeMatchesGatewayPayment,
  isOmiseChargeSuccessful,
  json,
  retrieveCharge,
} from './_lib/omise';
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
  if (!omiseEnabled()) return json({ ok: false, error: 'OMISE_DISABLED' }, 503, headers);

  const auth = req.headers.get('Authorization') || '';
  const jwt = auth.replace(/^Bearer\s+/i, '').trim();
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
    'omise_get_my_payment',
    { p_payment_id: paymentId },
    { userJwt: jwt, service: false },
  );
  if (looked.error) return json({ ok: false, error: looked.error }, 500, headers);
  if (looked.data == null) return json({ ok: false, error: 'PAYMENT_NOT_FOUND' }, 404, headers);

  const row = looked.data as Record<string, unknown>;
  if (String(row.user_id) !== user.id) return json({ ok: false, error: 'FORBIDDEN' }, 403, headers);

  if (String(row.status) === 'successful') {
    return json({
      ok: true,
      status: 'successful',
      replayed: true,
      payment: row,
      result: { replayed: true, status: 'successful' },
    }, 200, headers);
  }
  if (String(row.status) !== 'pending') {
    return json({ ok: true, status: String(row.status), payment: row }, 200, headers);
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

  if (charge.status === 'failed' || charge.status === 'expired' || charge.expired) {
    const st = charge.status === 'expired' || charge.expired ? 'expired' : 'failed';
    await supabaseRpc(
      'omise_mark_topup_failed',
      { p_charge_id: chargeId, p_event_id: `sync:${chargeId}:${st}`, p_status: st },
      { service: true },
    );
    return json({
      ok: true,
      status: st,
      charge_id: chargeId,
      failure_code: charge.failure_code ?? null,
    }, 200, headers);
  }

  if (!isOmiseChargeSuccessful(charge)) {
    return json({
      ok: true,
      status: 'pending',
      omise_status: charge.status,
      paid: charge.paid ?? false,
      charge_id: chargeId,
    }, 200, headers);
  }

  if (!chargeMatchesGatewayPayment(charge, row)) {
    return json({ ok: false, error: 'AMOUNT_MISMATCH' }, 400, headers);
  }

  // Service-role only — never call omise_complete_my_topup with user JWT
  const completed = await supabaseRpc(
    'omise_complete_topup',
    {
      p_charge_id: chargeId,
      p_event_id: `sync:${chargeId}`,
      p_amount_satang: charge.amount,
      p_currency: String(charge.currency || 'THB').toUpperCase(),
    },
    { service: true },
  );
  if (completed.error) {
    return json({ ok: false, error: completed.error, detail: 'complete' }, 500, headers);
  }

  const result = completed.data as Record<string, unknown> | null;
  return json({
    ok: true,
    status: 'successful',
    charge_id: chargeId,
    replayed: Boolean(result?.replayed),
    result: completed.data,
  }, 200, headers);
}
