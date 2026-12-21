import { env, requireEnv } from './env.js';

export type BeamCharge = {
  chargeId?: string;
  id?: string;
  merchantId?: string;
  referenceId?: string;
  status?: string;
  currency?: string;
  amount?: number;
  failureCode?: string | null;
  actionRequired?: string;
  encodedImage?: {
    expiry?: string | null;
    imageBase64Encoded?: string | null;
    rawData?: string | null;
  } | null;
  redirect?: { redirectUrl?: string | null } | null;
  paymentMethod?: { paymentMethodType?: string | null } | null;
};

export function beamEnabled(): boolean {
  const flag = (env('BEAM_ENABLED') || '').toLowerCase();
  if (flag === '0' || flag === 'false' || flag === 'off') return false;
  return Boolean(env('BEAM_MERCHANT_ID') && env('BEAM_API_KEY'));
}

export function beamApiBase(): string {
  const explicit = env('BEAM_API_BASE');
  if (explicit) return explicit.replace(/\/+$/, '');
  const mode = (env('BEAM_ENV') || 'playground').toLowerCase();
  return mode === 'production' || mode === 'live'
    ? 'https://api.beamcheckout.com'
    : 'https://playground.api.beamcheckout.com';
}

export function beamChargeId(charge: BeamCharge | null | undefined): string {
  return String(charge?.chargeId || charge?.id || '').trim();
}

export function beamQrDataUrl(charge: BeamCharge | null | undefined): string | null {
  const raw = String(charge?.encodedImage?.imageBase64Encoded || '').trim();
  if (!raw) return null;
  if (raw.startsWith('data:image/')) return raw;
  return `data:image/png;base64,${raw}`;
}

export function json(body: unknown, status = 200, headers?: HeadersInit): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
      ...(headers || {}),
    },
  });
}

function basicAuth(): string {
  const merchantId = requireEnv('BEAM_MERCHANT_ID');
  const apiKey = requireEnv('BEAM_API_KEY');
  return `Basic ${btoa(`${merchantId}:${apiKey}`)}`;
}

export async function beamFetch<T>(
  path: string,
  init?: RequestInit & { idempotencyKey?: string },
): Promise<{ ok: boolean; status: number; data: T | null; raw: string }> {
  const { idempotencyKey, ...rest } = init || {};
  const headers: Record<string, string> = {
    Authorization: basicAuth(),
    Accept: 'application/json',
  };
  if (rest.body && !(rest.headers && 'Content-Type' in (rest.headers as object))) {
    headers['Content-Type'] = 'application/json';
  }
  if (idempotencyKey) headers['x-beam-idempotency-key'] = idempotencyKey;
  const res = await fetch(`${beamApiBase()}${path}`, {
    ...rest,
    headers: {
      ...headers,
      ...(rest.headers as Record<string, string> | undefined),
    },
  });
  const raw = await res.text();
  let data: T | null = null;
  try {
    data = raw ? (JSON.parse(raw) as T) : null;
  } catch {
    data = null;
  }
  return { ok: res.ok, status: res.status, data, raw };
}

function beamErrorMessage(data: unknown, status: number, fallback: string): string {
  if (data && typeof data === 'object') {
    const err = data as { message?: string; code?: string; error?: { message?: string } };
    if (err.message) return String(err.message);
    if (err.error?.message) return String(err.error.message);
    if (err.code) return `${err.code}:${status}`;
  }
  return `${fallback}:${status}`;
}

export async function createPromptPayCharge(input: {
  amountSatang: number;
  referenceId: string;
  returnUrl: string;
  expiryTime: string;
}): Promise<BeamCharge> {
  const res = await beamFetch<BeamCharge & { message?: string }>('/api/v1/charges', {
    method: 'POST',
    idempotencyKey: input.referenceId,
    body: JSON.stringify({
      amount: input.amountSatang,
      currency: 'THB',
      referenceId: input.referenceId,
      returnUrl: input.returnUrl,
      paymentMethod: {
        paymentMethodType: 'QR_PROMPT_PAY',
        qrPromptPay: { expiryTime: input.expiryTime },
      },
    }),
  });
  if (!res.ok || !beamChargeId(res.data)) {
    throw new Error(beamErrorMessage(res.data, res.status, 'BEAM_CHARGE_FAILED'));
  }
  return res.data as BeamCharge;
}

export async function retrieveCharge(chargeId: string): Promise<BeamCharge> {
  const res = await beamFetch<BeamCharge & { message?: string }>(
    `/api/v1/charges/${encodeURIComponent(chargeId)}`,
  );
  if (!res.ok || !res.data) {
    throw new Error(beamErrorMessage(res.data, res.status, 'BEAM_RETRIEVE_FAILED'));
  }
  return res.data;
}

export function isBeamChargeSuccessful(charge: BeamCharge): boolean {
  return String(charge.status || '').toUpperCase() === 'SUCCEEDED';
}

export function beamChargeMatchesPayment(
  charge: BeamCharge,
  payment: Record<string, unknown>,
): boolean {
  const currency = String(charge.currency || 'THB').toUpperCase();
  if (currency !== 'THB') return false;
  const amount = Number(charge.amount);
  const expected = Math.round(Number(payment.amount_thb) * 100);
  if (!Number.isFinite(amount) || amount !== expected) return false;
  const reference = String(charge.referenceId || '').trim();
  const paymentId = String(payment.id || '').trim();
  if (reference && paymentId && reference !== paymentId) return false;
  return true;
}

function decodeBase64(value: string): Uint8Array {
  const normalized = value.replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4);
  const binary = atob(padded);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) out[i] = binary.charCodeAt(i);
  return out;
}

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** Verify X-Beam-Signature: base64(HMAC-SHA256(rawBody, base64decode(secret))). */
export async function verifyBeamWebhookSignature(
  rawBody: string,
  signatureHeader: string | null,
): Promise<boolean> {
  const secret = env('BEAM_WEBHOOK_SECRET');
  const signature = String(signatureHeader || '').trim();
  if (!secret || !signature) return false;
  const keyBytes = decodeBase64(secret);
  const key = await crypto.subtle.importKey(
    'raw',
    keyBytes,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const signed = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(rawBody));
  const digest = btoa(String.fromCharCode(...new Uint8Array(signed)));
  return timingSafeEqual(digest, signature);
}
