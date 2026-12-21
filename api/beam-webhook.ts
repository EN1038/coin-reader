/**
 * Beam webhook receiver — PromptPay top-up completion.
 * Dashboard URL: https://stockcomic.com/api/beam-webhook
 *
 * Credits Gold only after signature verification and a fresh charge retrieve
 * confirms SUCCEEDED with matching amount, currency, and referenceId.
 */
export const config = { runtime: 'edge' };

import { beamEnabled } from './_lib/env';
import {
  beamChargeId,
  beamChargeMatchesPayment,
  isBeamChargeSuccessful,
  json,
  retrieveCharge,
  verifyBeamWebhookSignature,
  type BeamCharge,
} from './_lib/beam';
import { fetchGatewayPaymentByCharge, supabaseRpc } from './_lib/supabaseAdmin';

function corsHeaders(): HeadersInit {
  return {
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, X-Beam-Signature, X-Beam-Event',
  };
}

export default async function handler(req: Request): Promise<Response> {
  const headers = corsHeaders();
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers });
  if (req.method === 'GET') {
    return json({
      ok: true,
      service: 'beam-webhook',
      enabled: beamEnabled(),
      hint: 'POST Beam events here. Use https://stockcomic.com/api/beam-webhook in Beam Lighthouse.',
    }, 200, headers);
  }
  if (req.method !== 'POST') return json({ ok: false, error: 'METHOD_NOT_ALLOWED' }, 405, headers);
  if (!beamEnabled()) return json({ ok: false, error: 'BEAM_DISABLED' }, 503, headers);

  const rawBody = await req.text();
  const signatureOk = await verifyBeamWebhookSignature(rawBody, req.headers.get('X-Beam-Signature'));
  if (!signatureOk) return json({ ok: false, error: 'INVALID_SIGNATURE' }, 401, headers);

  let payload: BeamCharge;
  try {
    payload = JSON.parse(rawBody) as BeamCharge;
  } catch {
    return json({ ok: false, error: 'INVALID_JSON' }, 400, headers);
  }

  const event = String(req.headers.get('X-Beam-Event') || req.headers.get('x-beam-event') || '').trim();
  const chargeId = beamChargeId(payload);
  if (!chargeId || (event && !event.startsWith('charge.'))) {
    return json({ ok: true, ignored: true, event: event || null }, 200, headers);
  }

  let charge: BeamCharge;
  try {
    charge = await retrieveCharge(chargeId);
  } catch {
    return json({ ok: false, error: 'CHARGE_RETRIEVE_FAILED' }, 502, headers);
  }

  const method = String(charge.paymentMethod?.paymentMethodType || '').toUpperCase();
  if (method && method !== 'QR_PROMPT_PAY') {
    return json({ ok: true, ignored: true, reason: 'NOT_PROMPTPAY' }, 200, headers);
  }

  if (isBeamChargeSuccessful(charge)) {
    const payment = await fetchGatewayPaymentByCharge(chargeId);
    if (!payment) return json({ ok: true, ignored: true, reason: 'PAYMENT_NOT_FOUND' }, 200, headers);
    if (!beamChargeMatchesPayment(charge, payment)) {
      return json({ ok: false, error: 'AMOUNT_MISMATCH' }, 400, headers);
    }
    const result = await supabaseRpc(
      'gateway_complete_topup',
      {
        p_charge_id: chargeId,
        p_event_id: `beam:${chargeId}:succeeded`,
        p_amount_satang: Number(charge.amount),
        p_currency: String(charge.currency || 'THB').toUpperCase(),
      },
      { service: true },
    );
    if (result.error) {
      if (/PAYMENT_NOT_FOUND/i.test(result.error)) {
        return json({ ok: true, ignored: true, reason: 'PAYMENT_NOT_FOUND' }, 200, headers);
      }
      return json({ ok: false, error: result.error }, 500, headers);
    }
    return json({ ok: true, handled: 'complete', result: result.data }, 200, headers);
  }

  if (String(charge.status || '').toUpperCase() === 'FAILED') {
    const result = await supabaseRpc(
      'gateway_mark_topup_failed',
      { p_charge_id: chargeId, p_event_id: `beam:${chargeId}:failed`, p_status: 'failed' },
      { service: true },
    );
    if (result.error && !/PAYMENT_NOT_FOUND/i.test(result.error)) {
      return json({ ok: false, error: result.error }, 500, headers);
    }
    return json({ ok: true, handled: 'failed' }, 200, headers);
  }

  return json({ ok: true, ignored: true, status: charge.status || null }, 200, headers);
}
