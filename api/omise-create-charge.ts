/**
 * Create Omise PromptPay charge for a prepared gateway payment.
 * POST JSON: { payment_id: uuid }  (preferred)
 *        or: { pack_id, client_request_id } (legacy — prepares then charges)
 * Header: Authorization: Bearer <supabase access token>
 */
export const config = { runtime: 'edge' };

import { env, omiseEnabled } from './_lib/env';
import {
  createPromptPayCharge,
  fetchQrDataUrl,
  json,
  retrieveCharge,
} from './_lib/omise';
import {
  fetchGatewayPayment,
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

function newId(): string {
  return crypto.randomUUID();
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

  let body: { payment_id?: string; pack_id?: string; client_request_id?: string };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return json({ ok: false, error: 'INVALID_JSON' }, 400, headers);
  }

  let snap: PaySnap | null = null;

  const paymentId = String(body.payment_id || '').trim();
  if (/^[0-9a-f-]{36}$/i.test(paymentId)) {
    const row = await fetchGatewayPayment(paymentId);
    if (!row) {
      return json({ ok: false, error: 'PAYMENT_NOT_FOUND' }, 404, headers);
    }
    if (String(row.user_id) !== user.id) {
      return json({ ok: false, error: 'FORBIDDEN' }, 403, headers);
    }
    snap = {
      payment_id: String(row.id),
      amount_thb: Number(row.amount_thb),
      coins: Number(row.coins),
      bonus_coins: Number(row.bonus_coins || 0),
      status: String(row.status),
      provider_charge_id: row.provider_charge_id ? String(row.provider_charge_id) : null,
    };
  } else {
    // Legacy: prepare on server with user JWT
    const packId = String(body.pack_id || '').trim();
    const clientRequestId = String(body.client_request_id || newId()).trim();
    if (!/^[0-9a-f-]{36}$/i.test(packId) || !/^[0-9a-f-]{36}$/i.test(clientRequestId)) {
      return json({ ok: false, error: 'INVALID_INPUT' }, 400, headers);
    }
    const prepared = await supabaseRpc(
      'omise_prepare_topup',
      { p_pack: packId, p_client_request_id: clientRequestId },
      { userJwt: jwt, service: false },
    );
    if (prepared.error) {
      const status = /LOGIN_REQUIRED|ACCOUNT_UNAVAILABLE/i.test(prepared.error)
        ? 401
        : /PACK_NOT_FOUND|INVALID/i.test(prepared.error)
          ? 400
          : 500;
      return json({ ok: false, error: prepared.error }, status, headers);
    }
    const prep = prepared.data as {
      payment_id: string;
      amount_thb: number;
      coins: number;
      bonus_coins: number;
      status: string;
      provider_charge_id: string | null;
    };
    snap = {
      payment_id: prep.payment_id,
      amount_thb: Number(prep.amount_thb),
      coins: Number(prep.coins),
      bonus_coins: Number(prep.bonus_coins || 0),
      status: prep.status,
      provider_charge_id: prep.provider_charge_id,
    };
  }

  if (!snap) {
    return json({ ok: false, error: 'INVALID_INPUT' }, 400, headers);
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
      const uri = charge.source?.scannable_code?.image?.download_uri || '';
      const qr = uri ? await fetchQrDataUrl(uri) : null;
      return json({
        ok: true,
        payment_id: snap.payment_id,
        charge_id: charge.id,
        amount_thb: snap.amount_thb,
        coins: snap.coins,
        bonus_coins: snap.bonus_coins,
        status: charge.status,
        qr_image: qr,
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

  const attached = await supabaseRpc(
    'omise_attach_charge',
    { p_payment_id: snap.payment_id, p_charge_id: charge.id },
    { service: true },
  );
  if (attached.error) {
    return json({ ok: false, error: attached.error }, 500, headers);
  }

  const uri = charge.source?.scannable_code?.image?.download_uri || '';
  const qr = uri ? await fetchQrDataUrl(uri) : null;

  return json({
    ok: true,
    payment_id: snap.payment_id,
    charge_id: charge.id,
    amount_thb: snap.amount_thb,
    coins: snap.coins,
    bonus_coins: snap.bonus_coins,
    status: charge.status,
    qr_image: qr,
    public_key: env('OMISE_PUBLIC_KEY') || null,
    replayed: false,
  }, 200, headers);
}
