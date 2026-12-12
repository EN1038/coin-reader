/**
 * Create Omise PromptPay charge for a prepared gateway payment.
 * POST JSON: { payment_id: uuid }
 * Header: Authorization: Bearer <supabase access token>
 */
export const config = { runtime: 'edge' };

import { env, omiseEnabled } from './_lib/env';
import { TOPUP_MAINTENANCE } from '../web/src/lib/topupAvailability';
import {
  createPromptPayCharge,
  extractQrDownloadUri,
  fetchQrDataUrl,
  json,
  retrieveCharge,
} from './_lib/omise';
import {
  supabaseAuthUser,
  supabaseRpc,
} from './_lib/supabaseAdmin';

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

type PaySnap = {
  payment_id: string;
  amount_thb: number;
  coins: number;
  bonus_coins: number;
  status: string;
  provider_charge_id: string | null;
};

export default async function handler(req: Request): Promise<Response> {
  const headers = corsHeaders(req);

  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers });
  }

  if (req.method !== 'POST') {
    return json({ ok: false, error: 'METHOD_NOT_ALLOWED' }, 405, headers);
  }

  if (TOPUP_MAINTENANCE) {
    return json({ ok: false, error: 'TOPUP_MAINTENANCE' }, 503, headers);
  }

  if (!omiseEnabled()) {
    return json({ ok: false, error: 'OMISE_DISABLED' }, 503, headers);
  }

  const auth = req.headers.get('Authorization') || '';
  const jwt = auth.replace(/^Bearer\s+/i, '').trim();
  if (!jwt) {
    return json({ ok: false, error: 'NO_TOKEN' }, 401, headers);
  }

  const user = await supabaseAuthUser(jwt);
  if (!user) {
    return json({ ok: false, error: 'AUTH_INVALID' }, 401, headers);
  }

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

  // Same auth path as browser prepare — user JWT + anon/publishable apikey
  const looked = await supabaseRpc(
    'omise_get_my_payment',
    { p_payment_id: paymentId },
    { userJwt: jwt, service: false },
  );
  if (looked.error) {
    return json({
      ok: false,
      error: looked.error,
      detail: 'get_my_payment',
    }, /LOGIN/i.test(looked.error) ? 401 : 500, headers);
  }
  if (looked.data == null) {
    return json({
      ok: false,
      error: 'PAYMENT_NOT_FOUND',
      detail: 'null_row',
      payment_id: paymentId,
    }, 404, headers);
  }

  const row = looked.data as Record<string, unknown>;
  const snap: PaySnap = {
    payment_id: String(row.id || paymentId),
    amount_thb: Number(row.amount_thb),
    coins: Number(row.coins),
    bonus_coins: Number(row.bonus_coins || 0),
    status: String(row.status),
    provider_charge_id: row.provider_charge_id ? String(row.provider_charge_id) : null,
  };

  if (String(row.user_id) !== user.id) {
    return json({ ok: false, error: 'FORBIDDEN' }, 403, headers);
  }

  if (snap.status === 'successful') {
    return json({
      ok: true,
      already_paid: true,
      payment_id: snap.payment_id,
      status: snap.status,
    }, 200, headers);
  }

  if (snap.status !== 'pending') {
    return json({ ok: false, error: 'PAYMENT_NOT_PENDING' }, 409, headers);
  }

  if (snap.provider_charge_id) {
    try {
      const charge = await retrieveCharge(snap.provider_charge_id);
      const uri = extractQrDownloadUri(charge);
      const qr = uri ? await fetchQrDataUrl(uri) : null;
      // qr_url has NO token — client must fetch with Authorization header
      const qrUrl = `/api/omise-qr?charge_id=${encodeURIComponent(charge.id)}`;
      if (!qr && !uri) {
        return json({ ok: false, error: 'QR_MISSING', charge_id: charge.id }, 502, headers);
      }
      return json({
        ok: true,
        payment_id: snap.payment_id,
        charge_id: charge.id,
        amount_thb: snap.amount_thb,
        coins: snap.coins,
        bonus_coins: snap.bonus_coins,
        status: charge.status,
        expires_at: charge.expires_at || null,
        qr_image: qr,
        qr_url: qrUrl,
        public_key: env('OMISE_PUBLIC_KEY') || null,
        replayed: true,
      }, 200, headers);
    } catch {
      return json({ ok: false, error: 'CHARGE_REUSE_FAILED' }, 502, headers);
    }
  }

  const amountSatang = Math.round(Number(snap.amount_thb) * 100);
  if (!Number.isFinite(amountSatang) || amountSatang < 100) {
    return json({ ok: false, error: 'INVALID_AMOUNT' }, 400, headers);
  }

  let charge;
  try {
    charge = await createPromptPayCharge({
      amountSatang,
      currency: 'THB',
      metadata: {
        payment_id: snap.payment_id,
        user_id: user.id,
      },
    });
  } catch (e) {
    return json({
      ok: false,
      error: e instanceof Error ? e.message : 'OMISE_CHARGE_FAILED',
    }, 502, headers);
  }

  // Prefer owner attach (user JWT); fall back to service_role
  let attached = await supabaseRpc(
    'omise_attach_my_charge',
    { p_payment_id: snap.payment_id, p_charge_id: charge.id },
    { userJwt: jwt, service: false },
  );
  if (attached.error) {
    attached = await supabaseRpc(
      'omise_attach_charge',
      { p_payment_id: snap.payment_id, p_charge_id: charge.id },
      { service: true },
    );
  }
  if (attached.error) {
    return json({ ok: false, error: attached.error, detail: 'attach' }, 500, headers);
  }

  const uri = extractQrDownloadUri(charge);
  const qr = uri ? await fetchQrDataUrl(uri) : null;
  const qrUrl = `/api/omise-qr?charge_id=${encodeURIComponent(charge.id)}`;

  if (!qr && !uri) {
    return json({
      ok: false,
      error: 'QR_MISSING',
      hint: 'Omise charge created but no PromptPay QR — enable PromptPay in Omise dashboard / email support@opn.ooo',
      charge_id: charge.id,
    }, 502, headers);
  }

  return json({
    ok: true,
    payment_id: snap.payment_id,
    charge_id: charge.id,
    amount_thb: snap.amount_thb,
    coins: snap.coins,
    bonus_coins: snap.bonus_coins,
    status: charge.status,
    expires_at: charge.expires_at || null,
    qr_image: qr,
    qr_url: qrUrl,
    public_key: env('OMISE_PUBLIC_KEY') || null,
    replayed: false,
  }, 200, headers);
}
