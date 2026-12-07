import { getSupabase } from './supabase';
import { AppError, appErrorFromBody, toAppError, type ErrorCode } from './errors';

function clientErr(code: ErrorCode, raw: string): AppError {
  return new AppError(code, { raw: { source: 'client', rawCode: raw }, scope: 'topup' });
}

type StripeQrAction = { image_url_png?: string; image_url_svg?: string; hosted_instructions_url?: string; expires_at?: number };
type StripeIntent = { id: string; status: string; next_action?: { promptpay_display_qr_code?: StripeQrAction } | null };
type StripeJs = {
  confirmPromptPayPayment: (
    clientSecret: string,
    options: { payment_method: { type: 'promptpay'; billing_details: { email: string } }; return_url: string },
  ) => Promise<{ error?: { message?: string; code?: string }; paymentIntent?: StripeIntent }>;
};
declare global { interface Window { Stripe?: (key: string) => StripeJs } }

export type StripeCreatePaymentResult = {
  ok: true; payment_id: string; payment_intent_id: string; client_secret: string;
  amount_thb: number; coins: number; bonus_coins: number; status: string;
  qr_image: string | null; expires_at: string | null; already_paid?: boolean;
};
export type StripePaymentStatus = {
  ok: true; payment_id: string; status: string; pack_id: string; amount_thb: number;
  coins: number; bonus_coins: number; provider_charge_id: string | null;
  transaction_id: string | null; balance: number; completed_at: string | null; owned?: boolean;
};
export type PendingStripeTopup = {
  paymentId: string; paymentIntentId: string; clientSecret: string; packId: string;
  amountThb: number; coins: number; bonusCoins: number; clientRequestId: string;
  expiresAt: string | null; createdAt?: string; savedAt: string;
};

const PENDING_KEY = 'stripe_pending_topup';
export const CUSTOM_TOPUP_PACK_ID = '00000000-0000-4000-8000-00000000c0c1';
export const CUSTOM_TOPUP_MIN_THB = 20;
export const CUSTOM_TOPUP_MAX_THB = 10000;

export function savePendingStripeTopup(row: PendingStripeTopup): void { try { sessionStorage.setItem(PENDING_KEY, JSON.stringify(row)); } catch { /* ignore */ } }
export function loadPendingStripeTopup(): PendingStripeTopup | null {
  try { const raw = sessionStorage.getItem(PENDING_KEY); const value = raw ? JSON.parse(raw) as PendingStripeTopup : null; return value?.paymentId ? value : null; } catch { return null; }
}
export function clearPendingStripeTopup(): void { try { sessionStorage.removeItem(PENDING_KEY); } catch { /* ignore */ } }

async function token(): Promise<string> {
  const sb = getSupabase();
  if (!sb) throw clientErr('SYS-001', 'SUPABASE_UNAVAILABLE');
  let { data, error } = await sb.auth.getSession();
  if (error) throw error;
  let jwt = data.session?.access_token;
  if (!jwt) { const refreshed = await sb.auth.refreshSession(); if (refreshed.error) throw refreshed.error; jwt = refreshed.data.session?.access_token; }
  if (!jwt) throw clientErr('AUTH-003', 'LOGIN_REQUIRED');
  return jwt;
}

async function getIntent(paymentId: string): Promise<Record<string, unknown>> {
  const jwt = await token();
  const response = await fetch('/api/stripe-create-payment-intent', {
    method: 'POST', headers: { Authorization: `Bearer ${jwt}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ payment_id: paymentId }),
  });
  const body = await response.json().catch(() => ({})) as Record<string, unknown>;
  if (!response.ok || body.ok === false) throw appErrorFromBody(response.status, body, { scope: 'topup' });
  return body;
}

async function loadStripe(key: string): Promise<StripeJs> {
  if (!window.Stripe) {
    await new Promise<void>((resolve, reject) => {
      const script = document.createElement('script');
      script.src = 'https://js.stripe.com/v3/'; script.async = true;
      script.onload = () => resolve(); script.onerror = () => reject(new Error('STRIPE_JS_LOAD_FAILED'));
      document.head.appendChild(script);
    });
  }
  if (!window.Stripe) throw new Error('STRIPE_JS_UNAVAILABLE');
  return window.Stripe(key);
}

async function confirmIntent(data: Record<string, unknown>): Promise<StripeCreatePaymentResult> {
  const secret = String(data.client_secret || '');
  const key = String(data.publishable_key || '');
  const intentId = String(data.payment_intent_id || '');
  if (!secret || !key || !intentId) throw clientErr('PAY-109', 'STRIPE_INTENT_INCOMPLETE');
  const sb = getSupabase();
  const { data: session } = await sb!.auth.getSession();
  const email = String(session.session?.user.email || '');
  const stripe = await loadStripe(key);
  const result = await stripe.confirmPromptPayPayment(secret, {
    payment_method: { type: 'promptpay', billing_details: { email } },
    return_url: `${window.location.origin}/wallet/pay/pending?payment_intent=${encodeURIComponent(intentId)}`,
  });
  if (result.error) throw new Error(result.error.code || result.error.message || 'STRIPE_CONFIRM_FAILED');
  const intent = result.paymentIntent;
  const action = intent?.next_action?.promptpay_display_qr_code;
  return {
    ok: true, payment_id: String(data.payment_id), payment_intent_id: intent?.id || intentId,
    client_secret: secret, amount_thb: Number(data.amount_thb || 0), coins: Number(data.coins || 0),
    bonus_coins: Number(data.bonus_coins || 0), status: intent?.status || String(data.status || 'requires_action'),
    qr_image: action?.image_url_png || action?.image_url_svg || null,
    expires_at: action?.expires_at ? new Date(action.expires_at * 1000).toISOString() : null,
  };
}

async function prepare(packId: string, requestId: string, amount?: number) {
  const sb = getSupabase();
  if (!sb) throw clientErr('SYS-001', 'SUPABASE_UNAVAILABLE');
  const { data, error } = amount == null
    ? await sb.rpc('stripe_prepare_topup', { p_pack: packId, p_client_request_id: requestId })
    : await sb.rpc('stripe_prepare_custom_topup', { p_amount_thb: amount, p_client_request_id: requestId });
  if (error) throw toAppError(error, { scope: 'topup' });
  if (!(data as { payment_id?: string })?.payment_id) throw clientErr('PAY-109', 'PREPARE_FAILED');
  return data as Record<string, unknown>;
}

export async function createStripePromptPay(input: { packId: string; customAmountThb?: number; clientRequestId: string }): Promise<StripeCreatePaymentResult> {
  const prepared = await prepare(input.packId, input.clientRequestId, input.customAmountThb);
  if (String(prepared.status) === 'successful') return {
    ok: true, already_paid: true, payment_id: String(prepared.payment_id), payment_intent_id: String(prepared.provider_charge_id || ''),
    client_secret: '', amount_thb: Number(prepared.amount_thb), coins: Number(prepared.coins), bonus_coins: Number(prepared.bonus_coins || 0),
    status: 'succeeded', qr_image: null, expires_at: null,
  };
  const intent = await getIntent(String(prepared.payment_id));
  if (String(intent.status) === 'succeeded') {
    await syncStripePayment(String(prepared.payment_id));
    return {
      ok: true, already_paid: true, payment_id: String(prepared.payment_id),
      payment_intent_id: String(intent.payment_intent_id), client_secret: String(intent.client_secret || ''),
      amount_thb: Number(intent.amount_thb || prepared.amount_thb || 0),
      coins: Number(intent.coins || prepared.coins || 0), bonus_coins: Number(intent.bonus_coins || prepared.bonus_coins || 0),
      status: 'succeeded', qr_image: null, expires_at: null,
    };
  }
  return confirmIntent(intent);
}

export async function restoreStripePromptPay(input: { paymentId: string }): Promise<StripeCreatePaymentResult> {
  const data = await getIntent(input.paymentId);
  const action = (data.next_action as { promptpay_display_qr_code?: StripeQrAction } | null)?.promptpay_display_qr_code;
  const expires = action?.expires_at;
  return {
    ok: true, payment_id: String(data.payment_id), payment_intent_id: String(data.payment_intent_id),
    client_secret: String(data.client_secret || ''), amount_thb: Number(data.amount_thb || 0),
    coins: Number(data.coins || 0), bonus_coins: Number(data.bonus_coins || 0), status: String(data.status || 'pending'),
    qr_image: action?.image_url_png || action?.image_url_svg || null,
    expires_at: expires ? new Date(expires * 1000).toISOString() : null,
  };
}

export async function getStripePaymentStatus(paymentId: string): Promise<StripePaymentStatus> {
  const sb = getSupabase(); if (!sb) throw clientErr('SYS-001', 'SUPABASE_UNAVAILABLE');
  const { data, error } = await sb.rpc('stripe_get_payment_status', { p_payment_id: paymentId });
  if (error) throw toAppError(error, { scope: 'topup' });
  const row = data as Record<string, unknown>;
  return { ok: true, payment_id: String(row.payment_id || paymentId), status: String(row.status || 'pending'), pack_id: String(row.pack_id || ''), amount_thb: Number(row.amount_thb || 0), coins: Number(row.coins || 0), bonus_coins: Number(row.bonus_coins || 0), provider_charge_id: row.provider_charge_id ? String(row.provider_charge_id) : null, transaction_id: row.transaction_id ? String(row.transaction_id) : null, balance: Number(row.balance || 0), completed_at: row.completed_at ? String(row.completed_at) : null };
}

export async function syncStripePayment(paymentId: string, opts?: { maxAttempts?: number }): Promise<StripePaymentStatus> {
  const count = opts?.maxAttempts ?? 3;
  for (let attempt = 0; ; attempt += 1) {
    const jwt = await token();
    const response = await fetch('/api/stripe-sync-payment', { method: 'POST', headers: { Authorization: `Bearer ${jwt}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ payment_id: paymentId }) });
    const body = await response.json().catch(() => ({})) as Record<string, unknown>;
    if (response.ok && body.ok !== false) return getStripePaymentStatus(paymentId);
    if (attempt + 1 >= count || response.status < 500) throw appErrorFromBody(response.status, body, { scope: 'topup' });
    await new Promise((resolve) => setTimeout(resolve, Math.min(6000, 700 * (2 ** attempt))));
  }
}

export async function getStripePaymentStatusByIntent(intentId: string): Promise<StripePaymentStatus> {
  const jwt = await token();
  const response = await fetch(`/api/stripe-payment-status?payment_intent=${encodeURIComponent(intentId)}`, { headers: { Authorization: `Bearer ${jwt}` } });
  const body = await response.json().catch(() => ({})) as Record<string, unknown>;
  if (!response.ok || body.ok === false) throw appErrorFromBody(response.status, body, { scope: 'topup' });
  return { ok: true, payment_id: String(body.payment_id || ''), status: String(body.status || 'checking'), pack_id: String(body.pack_id || ''), amount_thb: Number(body.amount_thb || 0), coins: Number(body.coins || 0), bonus_coins: Number(body.bonus_coins || 0), provider_charge_id: body.provider_charge_id ? String(body.provider_charge_id) : intentId, transaction_id: body.transaction_id ? String(body.transaction_id) : null, balance: Number(body.balance || 0), completed_at: body.completed_at ? String(body.completed_at) : null, owned: body.owned !== false };
}

