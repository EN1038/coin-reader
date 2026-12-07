/** Stripe webhook: verify signature, retrieve PaymentIntent, then credit Gold idempotently. */
export const config = { runtime: 'edge' };

import { env } from './_lib/env';
import { json, stripeEnabled, stripeIntentMatchesPayment, stripeRequest, verifyStripeSignature, type StripeEvent, type StripePaymentIntent } from './_lib/stripe';
import { fetchGatewayPaymentByCharge, supabaseRpc } from './_lib/supabaseAdmin';

export default async function handler(req: Request): Promise<Response> {
  if (req.method === 'GET') return json({
    ok: true,
    service: 'stripe-webhook',
    enabled: stripeEnabled(),
    webhook_configured: Boolean(env('STRIPE_WEBHOOK_SECRET')),
  });
  if (req.method !== 'POST') return json({ ok: false, error: 'METHOD_NOT_ALLOWED' }, 405);
  if (!stripeEnabled()) return json({ ok: false, error: 'STRIPE_DISABLED' }, 503);
  if (!env('STRIPE_WEBHOOK_SECRET')) return json({ ok: false, error: 'STRIPE_WEBHOOK_NOT_CONFIGURED' }, 503);
  const rawBody = await req.text();
  let signatureOk = false;
  try { signatureOk = await verifyStripeSignature(rawBody, req.headers.get('Stripe-Signature')); } catch { signatureOk = false; }
  if (!signatureOk) return json({ ok: false, error: 'INVALID_SIGNATURE' }, 401);
  let event: StripeEvent;
  try { event = JSON.parse(rawBody) as StripeEvent; } catch { return json({ ok: false, error: 'INVALID_JSON' }, 400); }
  if (!event.id || !event.type) return json({ ok: false, error: 'INVALID_EVENT' }, 400);
  if (!['payment_intent.succeeded', 'payment_intent.payment_failed', 'payment_intent.canceled'].includes(event.type)) {
    return json({ ok: true, ignored: true, type: event.type });
  }
  const eventIntentId = String(event.data?.object?.id || '');
  if (!eventIntentId.startsWith('pi_')) return json({ ok: false, error: 'INVALID_PAYMENT_INTENT' }, 400);
  let intent: StripePaymentIntent;
  try { intent = await stripeRequest<StripePaymentIntent>(`/payment_intents/${encodeURIComponent(eventIntentId)}`); }
  catch { return json({ ok: false, error: 'PAYMENT_INTENT_RETRIEVE_FAILED' }, 502); }
  const payment = await fetchGatewayPaymentByCharge(intent.id);
  if (!payment || String(payment.provider || '') !== 'stripe') return json({ ok: true, ignored: true, reason: 'PAYMENT_NOT_FOUND' });
  if (!stripeIntentMatchesPayment(intent, payment)) return json({ ok: false, error: 'PAYMENT_INTENT_MISMATCH' }, 400);

  if (event.type === 'payment_intent.succeeded') {
    if (intent.status !== 'succeeded') return json({ ok: false, error: 'PAYMENT_NOT_SUCCEEDED' }, 409);
    const completed = await supabaseRpc('stripe_complete_topup', {
      p_intent_id: intent.id,
      p_event_id: event.id,
      p_amount_satang: intent.amount,
      p_currency: intent.currency.toUpperCase(),
    }, { service: true });
    if (completed.error) return json({ ok: false, error: completed.error }, 500);
    return json({ ok: true, handled: 'complete', result: completed.data });
  }
  if (intent.status === 'canceled' || event.type === 'payment_intent.payment_failed') {
    const failed = await supabaseRpc('stripe_mark_topup_failed', {
      p_intent_id: intent.id,
      p_event_id: event.id,
      p_status: 'failed',
    }, { service: true });
    if (failed.error && !/PAYMENT_NOT_PENDING/i.test(failed.error)) return json({ ok: false, error: failed.error }, 500);
    return json({ ok: true, handled: 'failed' });
  }
  return json({ ok: true, ignored: true, status: intent.status });
}

