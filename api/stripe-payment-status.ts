/** Get the current user's top-up status by Stripe PaymentIntent ID. */
export const config = { runtime: 'edge' };

import { corsHeaders, json, stripeEnabled } from './_lib/stripe';
import { supabaseAuthUser, supabaseRpc } from './_lib/supabaseAdmin';

export default async function handler(req: Request): Promise<Response> {
  const headers = corsHeaders(req);
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers });
  if (req.method !== 'GET') return json({ ok: false, error: 'METHOD_NOT_ALLOWED' }, 405, headers);
  if (!stripeEnabled()) return json({ ok: false, error: 'STRIPE_DISABLED' }, 503, headers);
  const jwt = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '').trim();
  if (!jwt) return json({ ok: false, error: 'LOGIN_REQUIRED' }, 401, headers);
  if (!await supabaseAuthUser(jwt)) return json({ ok: false, error: 'LOGIN_REQUIRED' }, 401, headers);
  const paymentIntent = String(new URL(req.url).searchParams.get('payment_intent') || '').trim();
  if (!paymentIntent.startsWith('pi_')) return json({ ok: false, error: 'INVALID_INPUT' }, 400, headers);
  const result = await supabaseRpc('stripe_payment_by_intent', { p_intent_id: paymentIntent }, { userJwt: jwt });
  if (result.error) return json({ ok: false, error: result.error }, 500, headers);
  if (!result.data || typeof result.data !== 'object') return json({ ok: true, status: 'checking', owned: false }, 200, headers);
  const row = result.data as Record<string, unknown>;
  const status = await supabaseRpc('stripe_get_payment_status', { p_payment_id: row.id }, { userJwt: jwt });
  if (status.error) return json({ ok: false, error: status.error }, 500, headers);
  return json({ ok: true, owned: true, ...(status.data as object) }, 200, headers);
}

