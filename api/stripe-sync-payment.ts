/** Reconcile a user's payment by retrieving its PaymentIntent directly from Stripe. */
export const config = { runtime: 'edge' };

import { corsHeaders, json, stripeEnabled, stripeIntentMatchesPayment, stripeRequest, type StripePaymentIntent } from './_lib/stripe';
import { supabaseAuthUser, supabaseRpc } from './_lib/supabaseAdmin';

export default async function handler(req: Request): Promise<Response> {
  const headers = corsHeaders(req);
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers });
  if (req.method !== 'POST') return json({ ok: false, error: 'METHOD_NOT_ALLOWED' }, 405, headers);
  if (!stripeEnabled()) return json({ ok: false, error: 'STRIPE_DISABLED' }, 503, headers);
  const jwt = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '').trim();
  if (!jwt) return json({ ok: false, error: 'LOGIN_REQUIRED' }, 401, headers);
  const user = await supabaseAuthUser(jwt);
  if (!user) return json({ ok: false, error: 'AUTH_INVALID' }, 401, headers);
  let body: { payment_id?: string };
  try { body = await req.json() as typeof body; } catch { return json({ ok: false, error: 'INVALID_JSON' }, 400, headers); }
  const paymentId = String(body.payment_id || '').trim();
  if (!/^[0-9a-f-]{36}$/i.test(paymentId)) return json({ ok: false, error: 'INVALID_INPUT' }, 400, headers);
  const looked = await supabaseRpc('stripe_get_my_payment', { p_payment_id: paymentId }, { userJwt: jwt });
  if (looked.error) return json({ ok: false, error: looked.error }, 500, headers);
  if (!looked.data || typeof looked.data !== 'object') return json({ ok: false, error: 'PAYMENT_NOT_FOUND' }, 404, headers);
  const payment = looked.data as Record<string, unknown>;
  if (String(payment.user_id) !== user.id) return json({ ok: false, error: 'FORBIDDEN' }, 403, headers);
  if (String(payment.provider) !== 'stripe') return json({ ok: false, error: 'PAYMENT_GATEWAY_MISMATCH' }, 409, headers);
  if (String(payment.status) === 'successful') return json({ ok: true, status: 'successful', replayed: true }, 200, headers);
  const intentId = String(payment.provider_charge_id || '');
  if (!intentId.startsWith('pi_')) return json({ ok: false, error: 'PAYMENT_INTENT_MISSING' }, 409, headers);

  let intent: StripePaymentIntent;
  try { intent = await stripeRequest<StripePaymentIntent>(`/payment_intents/${encodeURIComponent(intentId)}`); }
  catch (error) { return json({ ok: false, error: error instanceof Error ? error.message : 'STRIPE_RETRIEVE_FAILED' }, 502, headers); }
  if (!stripeIntentMatchesPayment(intent, payment)) return json({ ok: false, error: 'PAYMENT_INTENT_MISMATCH' }, 409, headers);
  if (intent.status === 'succeeded') {
    const completed = await supabaseRpc('stripe_complete_topup', {
      p_intent_id: intent.id,
      p_event_id: `sync:${intent.id}`,
      p_amount_satang: intent.amount,
      p_currency: intent.currency.toUpperCase(),
    }, { service: true });
    if (completed.error) return json({ ok: false, error: completed.error }, 500, headers);
    return json({ ok: true, status: 'successful', result: completed.data }, 200, headers);
  }
  if (intent.status === 'canceled' || intent.status === 'requires_payment_method') {
    const failed = await supabaseRpc('stripe_mark_topup_failed', {
      p_intent_id: intent.id,
      p_event_id: `sync:${intent.id}:failed`,
      p_status: 'failed',
    }, { service: true });
    if (failed.error) return json({ ok: false, error: failed.error }, 500, headers);
    return json({ ok: true, status: 'failed' }, 200, headers);
  }
  return json({ ok: true, status: 'pending', stripe_status: intent.status }, 200, headers);
}

