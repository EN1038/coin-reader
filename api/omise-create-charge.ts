/**
 * Create Omise PromptPay charge for a coin pack.
 * POST JSON: { pack_id: uuid, client_request_id?: uuid }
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

function newId(): string {
  return crypto.randomUUID();
}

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
    return json({ ok: false, error: 'LOGIN_REQUIRED' }, 401, headers);
  }

  const user = await supabaseAuthUser(jwt);
  if (!user) {
    return json({ ok: false, error: 'LOGIN_REQUIRED' }, 401, headers);
  }

  let body: { pack_id?: string; client_request_id?: string };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return json({ ok: false, error: 'INVALID_JSON' }, 400, headers);
  }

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
    replayed?: boolean;
  };

  if (prep.status === 'successful') {
    return json({
      ok: true,
      already_paid: true,
      payment_id: prep.payment_id,
      status: prep.status,
    }, 200, headers);
  }

  if (prep.provider_charge_id) {
    // Reuse existing pending charge — client can poll / show same QR via retrieve
    try {
      const charge = await retrieveCharge(prep.provider_charge_id);
      const uri = charge.source?.scannable_code?.image?.download_uri || '';
      const qr = uri ? await fetchQrDataUrl(uri) : null;
      return json({
        ok: true,
        payment_id: prep.payment_id,
        charge_id: charge.id,
        amount_thb: prep.amount_thb,
        coins: prep.coins,
        bonus_coins: prep.bonus_coins,
        status: charge.status,
        qr_image: qr,
        public_key: env('OMISE_PUBLIC_KEY') || null,
        replayed: true,
      }, 200, headers);
    } catch {
      return json({ ok: false, error: 'CHARGE_REUSE_FAILED' }, 502, headers);
    }
  }

  const amountSatang = Math.round(Number(prep.amount_thb) * 100);
  if (!Number.isFinite(amountSatang) || amountSatang < 100) {
    return json({ ok: false, error: 'INVALID_AMOUNT' }, 400, headers);
  }

  let charge;
  try {
    charge = await createPromptPayCharge({
      amountSatang,
      currency: 'THB',
      metadata: {
        payment_id: prep.payment_id,
        user_id: user.id,
        pack_id: packId,
        client_request_id: clientRequestId,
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
    { p_payment_id: prep.payment_id, p_charge_id: charge.id },
    { service: true },
  );
  if (attached.error) {
    return json({ ok: false, error: attached.error }, 500, headers);
  }

  const uri = charge.source?.scannable_code?.image?.download_uri || '';
  const qr = uri ? await fetchQrDataUrl(uri) : null;

  return json({
    ok: true,
    payment_id: prep.payment_id,
    charge_id: charge.id,
    amount_thb: prep.amount_thb,
    coins: prep.coins,
    bonus_coins: prep.bonus_coins,
    status: charge.status,
    qr_image: qr,
    public_key: env('OMISE_PUBLIC_KEY') || null,
    replayed: false,
  }, 200, headers);
}
