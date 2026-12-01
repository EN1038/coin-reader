import { env, requireEnv } from './env';

const OMISE_API = 'https://api.omise.co';

export type OmiseCharge = {
  id: string;
  object?: string;
  amount: number;
  currency: string;
  status: string;
  paid?: boolean;
  expired?: boolean;
  failure_code?: string | null;
  source?: {
    type?: string;
    scannable_code?: {
      image?: { download_uri?: string };
    };
  } | null;
  metadata?: Record<string, string> | null;
};

export type OmiseEvent = {
  id: string;
  object?: string;
  key?: string;
  data?: OmiseCharge | null;
};

function basicAuth(secret: string): string {
  // Omise: secret key as username, empty password
  const token = btoa(`${secret}:`);
  return `Basic ${token}`;
}

export async function omiseFetch<T>(
  path: string,
  init?: RequestInit & { secret?: string },
): Promise<{ ok: boolean; status: number; data: T | null; raw: string }> {
  const secret = init?.secret || requireEnv('OMISE_SECRET_KEY');
  const { secret: _s, ...rest } = init || {};
  const res = await fetch(`${OMISE_API}${path}`, {
    ...rest,
    headers: {
      Authorization: basicAuth(secret),
      ...(rest.body ? { 'Content-Type': 'application/json' } : {}),
      ...(rest.headers || {}),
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

export async function createPromptPayCharge(input: {
  amountSatang: number;
  currency?: string;
  metadata: Record<string, string>;
  returnUri?: string;
}): Promise<OmiseCharge> {
  const body = new URLSearchParams();
  body.set('amount', String(input.amountSatang));
  body.set('currency', (input.currency || 'THB').toLowerCase());
  body.set('source[type]', 'promptpay');
  if (input.returnUri) body.set('return_uri', input.returnUri);
  for (const [k, v] of Object.entries(input.metadata)) {
    body.set(`metadata[${k}]`, v);
  }

  const res = await omiseFetch<OmiseCharge>('/charges', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
  });
  if (!res.ok || !res.data?.id) {
    throw new Error(
      res.data && typeof res.data === 'object' && 'message' in (res.data as object)
        ? String((res.data as { message?: string }).message)
        : `OMISE_CHARGE_FAILED:${res.status}`,
    );
  }
  return res.data;
}

export async function retrieveCharge(chargeId: string): Promise<OmiseCharge> {
  const res = await omiseFetch<OmiseCharge>(`/charges/${encodeURIComponent(chargeId)}`);
  if (!res.ok || !res.data?.id) {
    throw new Error(`OMISE_RETRIEVE_FAILED:${res.status}`);
  }
  return res.data;
}

export async function fetchQrDataUrl(downloadUri: string): Promise<string | null> {
  if (!downloadUri) return null;
  const secret = requireEnv('OMISE_SECRET_KEY');
  const res = await fetch(downloadUri, {
    headers: { Authorization: basicAuth(secret) },
  });
  if (!res.ok) return null;
  const buf = new Uint8Array(await res.arrayBuffer());
  let binary = '';
  for (let i = 0; i < buf.length; i += 1) binary += String.fromCharCode(buf[i]!);
  const b64 = btoa(binary);
  const ct = res.headers.get('content-type') || 'image/png';
  return `data:${ct};base64,${b64}`;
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
    // Allow test wiring before Roll secret — still re-fetch charge in handler.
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
    // Copy into a plain ArrayBuffer — TS 5.9 BufferSource rejects Uint8Array<ArrayBufferLike>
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
