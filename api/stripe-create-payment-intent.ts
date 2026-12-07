/** Create/reuse a Stripe PromptPay PaymentIntent for an authenticated top-up. */
export const config = { runtime: 'edge' };

import { env } from './_lib/env';
import { corsHeaders, createPromptPayIntent, json, stripeEnabled, stripeIntentMatchesPayment, stripeRequest, type StripePaymentIntent } from './_lib/stripe';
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
  if (looked.error) return json({ ok: false, error: looked.error }, /LOGIN/i.test(looked.error) ? 401 : 500, headers);
  if (!looked.data || typeof looked.data !== 'object') return json({ ok: false, error: 'PAYMENT_NOT_FOUND' }, 404, headers);
  const payment = looked.data as Record<string, unknown>;
  if (String(payment.user_id) !== user.id) return json({ ok: false, error: 'FORBIDDEN' }, 403, headers);
  if (String(payment.provider || '') !== 'stripe') return json({ ok: false, error: 'PAYMENT_GATEWAY_MISMATCH' }, 409, headers);
  if (String(payment.status) === 'successful') return json({ ok: true, already_paid: true, payment_id: paymentId }, 200, headers);
  if (String(payment.status) !== 'pending') return json({ ok: false, error: 'PAYMENT_NOT_PENDING' }, 409, headers);

  let intent: StripePaymentIntent;
  try {
    const existingId = String(payment.provider_charge_id || '');
    intent = existingId
      ? await stripeRequest<StripePaymentIntent>(`/payment_intents/${encodeURIComponent(existingId)}`)
      : await createPromptPayIntent({ amountSatang: Math.round(Number(payment.amount_thb) * 100), paymentId, userId: user.id });
  } catch (error) {
    return json({ ok: false, error: error instanceof Error ? error.message : 'STRIPE_INTENT_FAILED' }, 502, headers);
  }
  if (intent.metadata?.payment_id !== paymentId || intent.metadata?.user_id !== user.id
      || intent.amount !== Math.round(Number(payment.amount_thb) * 100) || intent.currency.toLowerCase() !== 'thb') {
    return json({ ok: false, error: 'PAYMENT_INTENT_MISMATCH' }, 409, headers);
  }
  if (payment.provider_charge_id && !stripeIntentMatchesPayment(intent, payment)) {
    return json({ ok: false, error: 'PAYMENT_INTENT_MISMATCH' }, 409, headers);
  }
  if (!payment.provider_charge_id) {
    const attached = await supabaseRpc('stripe_attach_my_payment_intent', { p_payment_id: paymentId, p_intent_id: intent.id }, { userJwt: jwt });
    if (attached.error) return json({ ok: false, error: attached.error, detail: 'attach' }, 500, headers);
  }
  return json({
    ok: true,
    payment_id: paymentId,
    payment_intent_id: intent.id,
    client_secret: intent.client_secret,
    publishable_key: env('STRIPE_PUBLISHABLE_KEY'),
    amount_thb: Number(payment.amount_thb),
    coins: Number(payment.coins),
    bonus_coins: Number(payment.bonus_coins || 0),
    status: intent.status,
    next_action: intent.next_action || null,
  }, 200, headers);
}

