import { env, requireEnv } from './env';

const OMISE_API = 'https://api.omise.co';
const OMISE_VERSION = '2019-05-29';

export type OmiseCharge = {
  id: string;
  object?: string;
  amount: number;
  currency: string;
  status: string;
  paid?: boolean;
  expired?: boolean;
  /** ISO8601 — PromptPay QR validity window */
  expires_at?: string | null;
  failure_code?: string | null;
  source?: {
    id?: string;
    type?: string;
    scannable_code?: {
      object?: string;
      type?: string;
      image?: {
        id?: string;
        download_uri?: string;
        location?: string;
        filename?: string;
      };
      raw_data?: string | null;
    } | null;
  } | null;
  metadata?: Record<string, string> | null;
};

export type OmiseEvent = {
  id: string;
  object?: string;
  key?: string;
  data?: OmiseCharge | null;
};

type OmiseErrorBody = {
  object?: string;
  code?: string;
  message?: string;
};

function basicAuth(secret: string): string {
  const token = btoa(`${secret}:`);
  return `Basic ${token}`;
}

export async function omiseFetch<T>(
  path: string,
  init?: RequestInit & { secret?: string; publicKey?: boolean },
): Promise<{ ok: boolean; status: number; data: T | null; raw: string }> {
  const key = init?.publicKey
    ? requireEnv('OMISE_PUBLIC_KEY')
    : (init?.secret || requireEnv('OMISE_SECRET_KEY'));
  const { secret: _s, publicKey: _p, ...rest } = init || {};
  const headers: Record<string, string> = {
    Authorization: basicAuth(key),
    'Omise-Version': OMISE_VERSION,
  };
  if (rest.body && !(rest.headers && 'Content-Type' in (rest.headers as object))) {
    headers['Content-Type'] = 'application/x-www-form-urlencoded';
  }
  const res = await fetch(`${OMISE_API}${path}`, {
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

function omiseErrorMessage(data: unknown, status: number, fallback: string): string {
  if (data && typeof data === 'object' && data !== null) {
    const err = data as OmiseErrorBody;
    if (err.message) return String(err.message);
    if (err.code) return `${err.code}:${status}`;
  }
  return `${fallback}:${status}`;
}

export function extractQrDownloadUri(charge: OmiseCharge | null | undefined): string | null {
  const uri = charge?.source?.scannable_code?.image?.download_uri;
  return uri && String(uri).startsWith('http') ? String(uri) : null;
}

export async function createPromptPayCharge(input: {
  amountSatang: number;
  currency?: string;
  metadata: Record<string, string>;
  returnUri?: string;
}): Promise<OmiseCharge> {
  const currency = (input.currency || 'THB').toLowerCase();
  const amount = String(input.amountSatang);

  // Step 1: create PromptPay source (docs: then charge with source id)
  const sourceBody = new URLSearchParams();
  sourceBody.set('amount', amount);
  sourceBody.set('currency', currency);
  sourceBody.set('type', 'promptpay');

  const sourceRes = await omiseFetch<{ id?: string } & OmiseErrorBody>('/sources', {
    method: 'POST',
    body: sourceBody.toString(),
    secret: requireEnv('OMISE_SECRET_KEY'),
  });
  if (!sourceRes.ok || !sourceRes.data?.id) {
    throw new Error(omiseErrorMessage(sourceRes.data, sourceRes.status, 'OMISE_SOURCE_FAILED'));
  }

  // Step 2: create charge from source
  // PromptPay supports per-charge expires_at (max 24h). Align UI poll/countdown to 15 min.
  const expiresAt = new Date(Date.now() + 15 * 60 * 1000)
    .toISOString()
    .replace(/\.\d{3}Z$/, 'Z');
  const chargeBody = new URLSearchParams();
  chargeBody.set('amount', amount);
  chargeBody.set('currency', currency);
  chargeBody.set('source', sourceRes.data.id);
  chargeBody.set('expires_at', expiresAt);
  if (input.returnUri) chargeBody.set('return_uri', input.returnUri);
  for (const [k, v] of Object.entries(input.metadata)) {
    chargeBody.set(`metadata[${k}]`, v);
  }

  const chargeRes = await omiseFetch<OmiseCharge>('/charges', {
    method: 'POST',
    body: chargeBody.toString(),
  });
  if (!chargeRes.ok || !chargeRes.data?.id) {
    throw new Error(omiseErrorMessage(chargeRes.data, chargeRes.status, 'OMISE_CHARGE_FAILED'));
  }

  let charge = chargeRes.data;
  if (!extractQrDownloadUri(charge)) {
    // Some responses need a follow-up retrieve before scannable_code appears
    try {
      charge = await retrieveCharge(charge.id);
    } catch {
      /* keep original */
    }
  }
  return charge;
}

export async function retrieveCharge(chargeId: string): Promise<OmiseCharge> {
  const res = await omiseFetch<OmiseCharge>(`/charges/${encodeURIComponent(chargeId)}`);
  if (!res.ok || !res.data?.id) {
    throw new Error(omiseErrorMessage(res.data, res.status, 'OMISE_RETRIEVE_FAILED'));
  }
  return res.data;
}

/**
 * Unified paid check for webhook + sync.
 * Require BOTH status === 'successful' AND paid === true (never OR).
 */
export function isOmiseChargeSuccessful(charge: Pick<OmiseCharge, 'status' | 'paid'>): boolean {
  return charge.status === 'successful' && charge.paid === true;
}

/** Omise amount (satang) + currency must match the pending gateway_payments row. */
export function chargeMatchesGatewayPayment(
  charge: Pick<OmiseCharge, 'amount' | 'currency'>,
  payment: { amount_thb?: unknown; currency?: unknown },
): boolean {
  const amountThb = Number(payment.amount_thb);
  if (!Number.isFinite(amountThb) || amountThb <= 0) return false;
  const expectedSatang = Math.round(amountThb * 100);
  if (charge.amount !== expectedSatang) return false;
  const chargeCur = String(charge.currency || '').toUpperCase();
  const payCur = String(payment.currency || 'THB').toUpperCase();
  return chargeCur === 'THB' && payCur === 'THB';
}

/** Map Omise failure_code to Thai UI copy (fail page). */
export function mapOmiseFailureMessage(
  failureCode: string | null | undefined,
  fallback = 'การชำระไม่สำเร็จ',
): string {
  const code = String(failureCode || '').trim().toLowerCase();
  if (!code) return fallback;
  const map: Record<string, string> = {
    insufficient_fund: 'ยอดเงินในบัญชีไม่พอ',
    payment_rejected: 'ธนาคารปฏิเสธรายการ',
    failed_processing: 'ประมวลผลไม่สำเร็จ กรุณาลองใหม่',
    payment_cancelled: 'ยกเลิกการชำระแล้ว',
    expired_charge: 'รายการหมดอายุ กรุณาสร้าง QR ใหม่',
    stolen_or_lost_card: 'บัตรไม่สามารถใช้ได้',
    failed_fraud_check: 'ระบบตรวจพบความเสี่ยง — ไม่สามารถชำระได้',
    invalid_account_number: 'บัญชีปลายทางไม่ถูกต้อง',
    invalid_account: 'บัญชีไม่ถูกต้อง',
  };
  return map[code] || fallback;
}

function bytesToBase64(buf: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < buf.length; i += chunk) {
    binary += String.fromCharCode(...buf.subarray(i, Math.min(i + chunk, buf.length)));
  }
  return btoa(binary);
}

/** Download Omise QR document → data URL (try secret auth, then unauthenticated signed URL). */
export async function fetchQrDataUrl(downloadUri: string): Promise<string | null> {
  if (!downloadUri) return null;
  const secret = requireEnv('OMISE_SECRET_KEY');
  const attempts: RequestInit[] = [
    {
      headers: {
        Authorization: basicAuth(secret),
        'Omise-Version': OMISE_VERSION,
        Accept: 'image/*,application/octet-stream,*/*',
      },
      redirect: 'follow',
    },
    {
      headers: { Accept: 'image/*,application/octet-stream,*/*' },
      redirect: 'follow',
    },
  ];

  for (const init of attempts) {
    try {
      const res = await fetch(downloadUri, init);
      if (!res.ok) continue;
      const buf = new Uint8Array(await res.arrayBuffer());
      if (buf.byteLength < 16) continue;
      let ct = (res.headers.get('content-type') || '').split(';')[0]!.trim();
      if (!ct || ct === 'application/octet-stream') {
        // Omise test QR is often PNG; live often SVG
        const head = String.fromCharCode(...buf.subarray(0, 8));
        ct = head.includes('PNG') ? 'image/png' : head.includes('SVG') || head.includes('svg')
          ? 'image/svg+xml'
          : 'image/png';
      }
      return `data:${ct};base64,${bytesToBase64(buf)}`;
    } catch {
      /* try next */
    }
  }
  return null;
}

function timingSafeEqualStr(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let out = 0;
  for (let i = 0; i < a.length; i += 1) out |= a.charCodeAt(i)! ^ b.charCodeAt(i)!;
  return out === 0;
}

/** Verify Omise-Signature (HMAC-SHA256 over `${timestamp}.${rawBody}`, secret is base64). */
export async function verifyOmiseWebhookSignature(
  rawBody: string,
  signatureHeader: string | null,
  timestampHeader: string | null,
  opts?: { toleranceSec?: number },
): Promise<boolean> {
  const secretB64 = env('OMISE_WEBHOOK_SECRET');
  if (!secretB64) {
    return true;
  }
  if (!signatureHeader || !timestampHeader) return false;
  const ts = Number(timestampHeader);
  if (!Number.isFinite(ts)) return false;
  const tolerance = opts?.toleranceSec ?? 300;
  if (tolerance > 0 && Math.abs(Date.now() / 1000 - ts) > tolerance) return false;

  let keyMaterial: ArrayBuffer;
  try {
    const bin = atob(secretB64);
    const keyBytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) keyBytes[i] = bin.charCodeAt(i);
    keyMaterial = keyBytes.buffer.slice(
      keyBytes.byteOffset,
      keyBytes.byteOffset + keyBytes.byteLength,
    ) as ArrayBuffer;
  } catch {
    return false;
  }

  const key = await crypto.subtle.importKey(
    'raw',
    keyMaterial,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const payload = new TextEncoder().encode(`${ts}.${rawBody}`);
  const sigBuf = await crypto.subtle.sign('HMAC', key, payload);
  const expected = btoa(String.fromCharCode(...Array.from(new Uint8Array(sigBuf))));

  const candidates = signatureHeader.split(',').map((s) => s.trim()).filter(Boolean);
  return candidates.some((c) => timingSafeEqualStr(c, expected));
}

export function json(data: unknown, status = 200, extraHeaders?: HeadersInit): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...(extraHeaders || {}),
    },
  });
}
