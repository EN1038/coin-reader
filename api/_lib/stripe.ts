import { env, requireEnv } from './env';

const STRIPE_API = 'https://api.stripe.com/v1';

export type StripePaymentIntent = {
  id: string;
  object: 'payment_intent';
  amount: number;
  currency: string;
  status: string;
  client_secret?: string | null;
  metadata?: Record<string, string>;
  next_action?: {
    promptpay_display_qr_code?: {
      image_url_png?: string;
      image_url_svg?: string;
      hosted_instructions_url?: string;
      expires_at?: number;
    };
  } | null;
  last_payment_error?: { code?: string; message?: string } | null;
};

export type StripeEvent = {
  id: string;
  type: string;
  data?: { object?: StripePaymentIntent };
};

export function stripeEnabled(): boolean {
  const flag = (env('STRIPE_ENABLED') || '').toLowerCase();
  if (flag === '0' || flag === 'false' || flag === 'off') return false;
  return Boolean(env('STRIPE_SECRET_KEY') && env('STRIPE_PUBLISHABLE_KEY'));
}

export function json(data: unknown, status = 200, headers: HeadersInit = {}): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', ...headers },
  });
}

export function corsHeaders(req: Request): HeadersInit {
  const origin = req.headers.get('Origin') || '';
  let hostname = '';
  try { hostname = origin ? new URL(origin).hostname.toLowerCase() : ''; } catch { /* reject malformed origins */ }
  const allowed = !origin || hostname === 'stockcomic.com' || hostname.endsWith('.stockcomic.com')
    || hostname === 'vercel.app' || hostname.endsWith('.vercel.app') || hostname === 'localhost' || hostname === '127.0.0.1';
  return {
    'Access-Control-Allow-Origin': allowed ? origin || '*' : 'https://stockcomic.com',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
  };
}

export async function stripeRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  headers.set('Authorization', `Bearer ${requireEnv('STRIPE_SECRET_KEY')}`);
  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/x-www-form-urlencoded');
  }
  const response = await fetch(`${STRIPE_API}${path}`, { ...init, headers });
  const raw = await response.text();
  let data: any;
  try { data = raw ? JSON.parse(raw) : {}; } catch { data = {}; }
  if (!response.ok) {
    const message = String(data?.error?.code || data?.error?.type || `STRIPE_API_${response.status}`);
    throw new Error(message);
  }
  return data as T;
}

export async function createPromptPayIntent(input: {
  amountSatang: number;
  paymentId: string;
  userId: string;
}): Promise<StripePaymentIntent> {
  const body = new URLSearchParams();
  body.set('amount', String(input.amountSatang));
  body.set('currency', 'thb');
  body.set('payment_method_types[0]', 'promptpay');
  body.set('metadata[payment_id]', input.paymentId);
  body.set('metadata[user_id]', input.userId);
  return stripeRequest<StripePaymentIntent>('/payment_intents', {
    method: 'POST',
    headers: { 'Idempotency-Key': `stockcomic:${input.paymentId}` },
    body,
  });
}

export function stripeIntentMatchesPayment(
  intent: StripePaymentIntent,
  payment: Record<string, unknown>,
): boolean {
  const amount = Math.round(Number(payment.amount_thb) * 100);
  return intent.object === 'payment_intent'
    && intent.id === String(payment.provider_charge_id || '')
    && intent.amount === amount
    && intent.currency.toLowerCase() === 'thb'
    && intent.metadata?.payment_id === String(payment.id || '')
    && intent.metadata?.user_id === String(payment.user_id || '');
}

function toHex(buffer: ArrayBuffer): string {
  return Array.from(new Uint8Array(buffer), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

export async function verifyStripeSignature(rawBody: string, header: string | null): Promise<boolean> {
  if (!header) return false;
  const fields = header.split(',').map((part) => part.split('=', 2));
  const timestamp = fields.find(([key]) => key === 't')?.[1] || '';
  const signatures = fields.filter(([key]) => key === 'v1').map(([, value]) => value || '');
  const seconds = Number(timestamp);
  if (!Number.isFinite(seconds) || Math.abs(Date.now() / 1000 - seconds) > 300 || !signatures.length) return false;

  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(requireEnv('STRIPE_WEBHOOK_SECRET')),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const expected = toHex(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${timestamp}.${rawBody}`)));
  return signatures.some((candidate) => {
    if (!/^[0-9a-f]{64}$/i.test(candidate) || candidate.length !== expected.length) return false;
    let mismatch = 0;
    for (let i = 0; i < expected.length; i += 1) mismatch |= expected.charCodeAt(i) ^ candidate.toLowerCase().charCodeAt(i);
    return mismatch === 0;
  });
}

