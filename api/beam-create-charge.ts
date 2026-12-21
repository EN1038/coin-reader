/**
 * Create a Beam PromptPay charge for a prepared gateway payment.
 * POST JSON: { payment_id: uuid }
 * Header: Authorization: Bearer <supabase access token>
 */
export const config = { runtime: 'edge' };

import { env } from './_lib/env';
import { TOPUP_MAINTENANCE } from '../web/src/lib/topupAvailability';
import {
  beamChargeId,
  beamEnabled,
  beamQrDataUrl,
  createPromptPayCharge,
  json,
  retrieveCharge,
  type BeamCharge,
} from './_lib/beam';
import { fetchGatewayPaymentByCharge, supabaseAuthUser, supabaseRpc } from './_lib/supabaseAdmin';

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

async function rememberCharge(paymentId: string, charge: BeamCharge, qrImage: string | null): Promise<void> {
  const cfgUrl = (env('SUPABASE_URL') || env('VITE_SUPABASE_URL') || '').replace(/\/+$/, '');
  const service = env('SUPABASE_SERVICE_ROLE_KEY') || '';
  if (!cfgUrl || !service) return;
  const existing = await fetchGatewayPaymentByCharge(beamChargeId(charge));
  const metadata = existing?.metadata && typeof existing.metadata === 'object'
    ? existing.metadata as Record<string, unknown>
    : {};
  await fetch(`${cfgUrl}/rest/v1/gateway_payments?id=eq.${encodeURIComponent(paymentId)}`, {
    method: 'PATCH',
    headers: {
      apikey: service,
      Authorization: `Bearer ${service}`,
      'Content-Type': 'application/json',
      Prefer: 'return=minimal',
    },
    body: JSON.stringify({
      provider: 'beam',
      metadata: {
        ...metadata,
        beam_qr_image: qrImage,
        beam_redirect_url: charge.redirect?.redirectUrl || null,
        beam_expires_at: charge.encodedImage?.expiry || null,
      },
    }),
  });
}

function storedQr(row: Record<string, unknown> | null): string | null {
  const metadata = row?.metadata;
  if (!metadata || typeof metadata !== 'object') return null;
  const qr = (metadata as Record<string, unknown>).beam_qr_image;
  return typeof qr === 'string' && qr.startsWith('data:image/') ? qr : null;
}

export default async function handler(req: Request): Promise<Response> {
  const headers = corsHeaders(req);
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers });
  if (req.method !== 'POST') return json({ ok: false, error: 'METHOD_NOT_ALLOWED' }, 405, headers);
  if (TOPUP_MAINTENANCE) return json({ ok: false, error: 'TOPUP_MAINTENANCE' }, 503, headers);
  if (!beamEnabled()) return json({ ok: false, error: 'BEAM_DISABLED' }, 503, headers);

  const jwt = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '').trim();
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
    'gateway_get_my_payment',
    { p_payment_id: paymentId },
    { userJwt: jwt, service: false },
  );
  if (looked.error) {
    return json({ ok: false, error: looked.error }, /LOGIN/i.test(looked.error) ? 401 : 500, headers);
  }
  if (looked.data == null) return json({ ok: false, error: 'PAYMENT_NOT_FOUND' }, 404, headers);

  const row = looked.data as Record<string, unknown>;
  if (String(row.user_id) !== user.id) return json({ ok: false, error: 'FORBIDDEN' }, 403, headers);

  if (String(row.status) === 'successful') {
    return json({
      ok: true,
      already_paid: true,
      payment_id: paymentId,
      charge_id: row.provider_charge_id || '',
      status: 'successful',
    }, 200, headers);
  }
  if (String(row.status) !== 'pending') {
    return json({ ok: false, error: 'PAYMENT_NOT_PENDING' }, 409, headers);
  }

  const existingChargeId = row.provider_charge_id ? String(row.provider_charge_id) : '';
  if (existingChargeId) {
    try {
      const charge = await retrieveCharge(existingChargeId);
      const saved = await fetchGatewayPaymentByCharge(existingChargeId);
      const qr = storedQr(saved) || beamQrDataUrl(charge);
      return json({
        ok: true,
        payment_id: paymentId,
        charge_id: existingChargeId,
        amount_thb: Number(row.amount_thb),
        coins: Number(row.coins),
        bonus_coins: Number(row.bonus_coins || 0),
        status: charge.status || 'PENDING',
        expires_at: charge.encodedImage?.expiry || null,
        qr_image: qr,
        redirect_url: charge.redirect?.redirectUrl || null,
        replayed: true,
      }, 200, headers);
    } catch {
      return json({ ok: false, error: 'CHARGE_REUSE_FAILED' }, 502, headers);
    }
  }

  const amountSatang = Math.round(Number(row.amount_thb) * 100);
  if (!Number.isFinite(amountSatang) || amountSatang < 100) {
    return json({ ok: false, error: 'INVALID_AMOUNT' }, 400, headers);
  }

  const expiryTime = new Date(Date.now() + 15 * 60 * 1000).toISOString().replace(/\.\d{3}Z$/, 'Z');
  const appUrl = (env('APP_URL') || 'https://stockcomic.com').replace(/\/+$/, '');
  let charge: BeamCharge;
  try {
    charge = await createPromptPayCharge({
      amountSatang,
      referenceId: paymentId,
      returnUrl: `${appUrl}/wallet/topup`,
      expiryTime,
    });
  } catch (e) {
    return json({
      ok: false,
      error: e instanceof Error ? e.message : 'BEAM_CHARGE_FAILED',
    }, 502, headers);
  }

  const chargeId = beamChargeId(charge);
  let attached = await supabaseRpc(
    'gateway_attach_my_charge',
    { p_payment_id: paymentId, p_charge_id: chargeId },
    { userJwt: jwt, service: false },
  );
  if (attached.error) {
    attached = await supabaseRpc(
      'gateway_attach_charge',
      { p_payment_id: paymentId, p_charge_id: chargeId },
      { service: true },
    );
  }
  if (attached.error) {
    return json({ ok: false, error: attached.error, detail: 'attach' }, 500, headers);
  }

  const qr = beamQrDataUrl(charge);
  await rememberCharge(paymentId, charge, qr);
  if (!qr && !charge.redirect?.redirectUrl) {
    return json({ ok: false, error: 'QR_MISSING', charge_id: chargeId }, 502, headers);
  }

  return json({
    ok: true,
    payment_id: paymentId,
    charge_id: chargeId,
    amount_thb: Number(row.amount_thb),
    coins: Number(row.coins),
    bonus_coins: Number(row.bonus_coins || 0),
    status: charge.status || 'PENDING',
    expires_at: charge.encodedImage?.expiry || expiryTime,
    qr_image: qr,
    redirect_url: charge.redirect?.redirectUrl || null,
    replayed: false,
  }, 200, headers);
}
