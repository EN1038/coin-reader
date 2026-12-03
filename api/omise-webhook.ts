/**
 * Omise (Opn) webhook receiver — PromptPay top-up completion.
 *
 * Dashboard URL (test or live):
 *   https://stockcomic.com/api/omise-webhook
 *
 * Env: OMISE_SECRET_KEY, OMISE_WEBHOOK_SECRET (after Roll secret),
 *      SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, OMISE_PUBLIC_KEY, OMISE_ENABLED
 *
 * Security: credits Gold only via service_role omise_complete_topup AFTER
 * retrieveCharge confirms successful+paid and amount/currency match the row.
 */
export const config = { runtime: 'edge' };

import { omiseEnabled } from './_lib/env';
import {
  chargeMatchesGatewayPayment,
  isOmiseChargeSuccessful,
  json,
  retrieveCharge,
  verifyOmiseWebhookSignature,
  type OmiseCharge,
  type OmiseEvent,
} from './_lib/omise';
import { fetchGatewayPaymentByCharge, supabaseRpc } from './_lib/supabaseAdmin';

function corsHeaders(req: Request): HeadersInit {
  const origin = req.headers.get('Origin') || '';
  const allow =
    !origin
    || origin.endsWith('stockcomic.com')
    || origin.endsWith('vercel.app')
    || origin.includes('localhost');
  return {
    'Access-Control-Allow-Origin': allow ? origin || '*' : 'https://stockcomic.com',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Omise-Signature, Omise-Signature-Timestamp',
  };
}

export default async function handler(req: Request): Promise<Response> {
  const headers = corsHeaders(req);

  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers });
  }

  if (req.method === 'GET') {
    return json(
      {
        ok: true,
        service: 'omise-webhook',
        enabled: omiseEnabled(),
        hint: 'POST Omise events here. Use https://stockcomic.com/api/omise-webhook in Omise dashboard.',
      },
      200,
      headers,
    );
  }

  if (req.method !== 'POST') {
    return json({ ok: false, error: 'METHOD_NOT_ALLOWED' }, 405, headers);
  }

  if (!omiseEnabled()) {
    return json({ ok: false, error: 'OMISE_DISABLED' }, 503, headers);
  }

  const rawBody = await req.text();
  const signatureOk = await verifyOmiseWebhookSignature(
    rawBody,
    req.headers.get('Omise-Signature'),
    req.headers.get('Omise-Signature-Timestamp'),
  );
  if (!signatureOk) {
    return json({ ok: false, error: 'INVALID_SIGNATURE' }, 401, headers);
  }

  let event: OmiseEvent;
  try {
    event = JSON.parse(rawBody) as OmiseEvent;
  } catch {
    return json({ ok: false, error: 'INVALID_JSON' }, 400, headers);
  }

  const eventKey = String(event.key || '');
  const eventId = String(event.id || '');
  const payload = event.data;
  const chargeId = payload?.id ? String(payload.id) : '';

  // Ignore unrelated events quickly (still 200 so Omise does not retry forever)
  if (!eventKey.startsWith('charge.') || !chargeId) {
    return json({ ok: true, ignored: true, key: eventKey || null }, 200, headers);
  }

  let charge: OmiseCharge;
  try {
    charge = await retrieveCharge(chargeId);
  } catch {
    return json({ ok: false, error: 'CHARGE_RETRIEVE_FAILED' }, 502, headers);
  }

  const sourceType = String(charge.source?.type || '');
  if (sourceType && sourceType !== 'promptpay') {
    return json({ ok: true, ignored: true, reason: 'NOT_PROMPTPAY' }, 200, headers);
  }

  if (isOmiseChargeSuccessful(charge)) {
    const payment = await fetchGatewayPaymentByCharge(charge.id);
    if (!payment) {
      return json({ ok: true, ignored: true, reason: 'PAYMENT_NOT_FOUND' }, 200, headers);
    }
    if (!chargeMatchesGatewayPayment(charge, payment)) {
      return json({ ok: false, error: 'AMOUNT_MISMATCH' }, 400, headers);
    }

    const result = await supabaseRpc(
      'omise_complete_topup',
      {
        p_charge_id: charge.id,
        p_event_id: eventId || `omise:${charge.id}:complete`,
        p_amount_satang: charge.amount,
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

  if (charge.status === 'failed' || charge.status === 'expired' || charge.expired === true) {
    const st = charge.status === 'expired' || charge.expired ? 'expired' : 'failed';
    const result = await supabaseRpc(
      'omise_mark_topup_failed',
      {
        p_charge_id: charge.id,
        p_event_id: eventId || `omise:${charge.id}:${st}`,
        p_status: st,
      },
      { service: true },
    );
    if (result.error && !/PAYMENT_NOT_FOUND/i.test(result.error)) {
      return json({ ok: false, error: result.error }, 500, headers);
    }
    return json({ ok: true, handled: st }, 200, headers);
  }

  return json({ ok: true, ignored: true, status: charge.status }, 200, headers);
}
