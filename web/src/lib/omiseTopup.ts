import { getSupabase } from './supabase';
import { AppError, appErrorFromBody, toAppError, type ErrorCode } from './errors';

/** error ฝั่ง client ที่มีรหัสแล้ว (ไม่มีข้อความดิบถึงผู้ใช้) */
function clientErr(code: ErrorCode, raw: string): AppError {
  return new AppError(code, { raw: { source: 'client', rawCode: raw }, scope: 'topup' });
}

export type OmiseCreateChargeResult = {
  ok: true;
  payment_id: string;
  charge_id: string;
  amount_thb: number;
  coins: number;
  bonus_coins: number;
  status: string;
  expires_at?: string | null;
  qr_image: string | null;
  qr_url?: string | null;
  already_paid?: boolean;
  replayed?: boolean;
};

export type OmisePaymentStatus = {
  ok: true;
  payment_id: string;
  status: 'pending' | 'successful' | 'failed' | 'expired' | 'checking' | string;
  pack_id: string;
  amount_thb: number;
  coins: number;
  bonus_coins: number;
  provider_charge_id: string | null;
  transaction_id: string | null;
  balance: number;
  completed_at: string | null;
  owned?: boolean;
};

export type PendingOmiseTopup = {
  paymentId: string;
  chargeId: string;
  packId: string;
  amountThb: number;
  coins: number;
  bonusCoins: number;
  clientRequestId: string;
  expiresAt: string | null;
  /** When the pending QR was first created (local) — caps 15m countdown */
  createdAt?: string;
  savedAt: string;
};

const PENDING_KEY = 'omise_pending_topup';

export function savePendingOmiseTopup(row: PendingOmiseTopup): void {
  try {
    sessionStorage.setItem(PENDING_KEY, JSON.stringify(row));
  } catch {
    /* quota / private mode */
  }
}

export function loadPendingOmiseTopup(): PendingOmiseTopup | null {
  try {
    const raw = sessionStorage.getItem(PENDING_KEY);
    if (!raw) return null;
    const row = JSON.parse(raw) as PendingOmiseTopup;
    if (!row?.paymentId) return null;
    return row;
  } catch {
    return null;
  }
}

export function clearPendingOmiseTopup(): void {
  try {
    sessionStorage.removeItem(PENDING_KEY);
  } catch {
    /* ignore */
  }
}

async function accessToken(): Promise<string> {
  const sb = getSupabase();
  if (!sb) throw clientErr('SYS-001', 'SUPABASE_UNAVAILABLE');

  let { data, error } = await sb.auth.getSession();
  if (error) throw error;
  let token = data.session?.access_token;

  if (!token) {
    const refreshed = await sb.auth.refreshSession();
    if (refreshed.error) throw refreshed.error;
    token = refreshed.data.session?.access_token;
  }

  if (!token) {
    ({ data } = await sb.auth.getSession());
    token = data.session?.access_token;
  }

  if (!token) throw clientErr('AUTH-003', 'LOGIN_REQUIRED');
  return token;
}

type PrepareRow = {
  payment_id: string;
  pack_id: string;
  amount_thb: number;
  coins: number;
  bonus_coins: number;
  status: string;
  provider_charge_id: string | null;
  replayed?: boolean;
};

/** แพ็กตัวแทนของยอดเติมอิสระ (ตรงกับ migration 20261203190000) */
export const CUSTOM_TOPUP_PACK_ID = '00000000-0000-4000-8000-00000000c0c1';
export const CUSTOM_TOPUP_MIN_THB = 20;
export const CUSTOM_TOPUP_MAX_THB = 10000;

/** Prepare pending payment via Supabase RPC (same auth path as wallet/packs). */
async function prepareTopup(
  packId: string,
  clientRequestId: string,
  customAmountThb?: number,
): Promise<PrepareRow> {
  const sb = getSupabase();
  if (!sb) throw clientErr('SYS-001', 'SUPABASE_UNAVAILABLE');
  const { data, error } = customAmountThb != null
    ? await sb.rpc('omise_prepare_custom_topup', {
      p_amount_thb: customAmountThb,
      p_client_request_id: clientRequestId,
    })
    : await sb.rpc('omise_prepare_topup', {
      p_pack: packId,
      p_client_request_id: clientRequestId,
    });
  if (error) throw toAppError(error, { scope: 'topup' });
  const row = data as PrepareRow;
  if (!row?.payment_id) throw clientErr('PAY-109', 'PREPARE_FAILED');
  return row;
}

async function fetchCreateCharge(paymentId: string, packId: string, clientRequestId: string): Promise<OmiseCreateChargeResult> {
  const token = await accessToken();
  const res = await fetch('/api/omise-create-charge', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      payment_id: paymentId,
      pack_id: packId,
      client_request_id: clientRequestId,
    }),
  });
  const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok || body.ok === false) {
    throw appErrorFromBody(res.status, body, { scope: 'topup' });
  }
  if (body.already_paid) {
    return {
      ok: true,
      already_paid: true,
      payment_id: String(body.payment_id || paymentId),
      charge_id: String(body.charge_id || ''),
      amount_thb: Number(body.amount_thb || 0),
      coins: Number(body.coins || 0),
      bonus_coins: Number(body.bonus_coins || 0),
      status: 'successful',
      expires_at: null,
      qr_image: null,
      qr_url: null,
    };
  }

  let qrImage = body.qr_image ? String(body.qr_image) : null;
  const chargeId = String(body.charge_id || '');
  const qrUrl = body.qr_url ? String(body.qr_url) : (chargeId ? `/api/omise-qr?charge_id=${encodeURIComponent(chargeId)}` : null);

  if (!qrImage && qrUrl) {
    try {
      const qrRes = await fetch(qrUrl, { headers: { Authorization: `Bearer ${token}` } });
      if (qrRes.ok) {
        const blob = await qrRes.blob();
        if (blob.size > 16) qrImage = URL.createObjectURL(blob);
      }
    } catch {
      /* keep null */
    }
  }

  return {
    ok: true,
    payment_id: String(body.payment_id || paymentId),
    charge_id: chargeId,
    amount_thb: Number(body.amount_thb || 0),
    coins: Number(body.coins || 0),
    bonus_coins: Number(body.bonus_coins || 0),
    status: String(body.status || 'pending'),
    expires_at: body.expires_at ? String(body.expires_at) : null,
    qr_image: qrImage,
    qr_url: qrUrl,
    replayed: Boolean(body.replayed),
  };
}

export async function createOmisePromptPayCharge(input: {
  /** แพ็กที่เลือก — ถ้าใส่ customAmountThb จะใช้ยอดนี้แทนแพ็ก (เติมตามจำนวน) */
  packId: string;
  customAmountThb?: number;
  clientRequestId: string;
}): Promise<OmiseCreateChargeResult> {
  const prepared = await prepareTopup(input.packId, input.clientRequestId, input.customAmountThb);

  if (prepared.status === 'successful') {
    return {
      ok: true,
      already_paid: true,
      payment_id: prepared.payment_id,
      charge_id: prepared.provider_charge_id || '',
      amount_thb: Number(prepared.amount_thb || 0),
      coins: Number(prepared.coins || 0),
      bonus_coins: Number(prepared.bonus_coins || 0),
      status: 'successful',
      expires_at: null,
      qr_image: null,
      replayed: true,
    };
  }

  const created = await fetchCreateCharge(
    prepared.payment_id,
    input.packId,
    input.clientRequestId,
  );
  return {
    ...created,
    amount_thb: created.amount_thb || Number(prepared.amount_thb || 0),
    coins: created.coins || Number(prepared.coins || 0),
    bonus_coins: created.bonus_coins || Number(prepared.bonus_coins || 0),
  };
}

/** Re-fetch QR for an existing pending payment (reload restore) — never prepares a new row. */
export async function restoreOmisePromptPayCharge(input: {
  paymentId: string;
  packId: string;
  clientRequestId: string;
}): Promise<OmiseCreateChargeResult> {
  return fetchCreateCharge(input.paymentId, input.packId, input.clientRequestId);
}

export async function getOmisePaymentStatus(paymentId: string): Promise<OmisePaymentStatus> {
  const sb = getSupabase();
  if (!sb) throw clientErr('SYS-001', 'SUPABASE_UNAVAILABLE');
  const { data, error } = await sb.rpc('omise_get_payment_status', {
    p_payment_id: paymentId,
  });
  if (error) throw toAppError(error, { scope: 'topup' });
  const body = data as Record<string, unknown>;
  return {
    ok: true,
    payment_id: String(body.payment_id || paymentId),
    status: String(body.status || 'pending'),
    pack_id: String(body.pack_id || ''),
    amount_thb: Number(body.amount_thb || 0),
    coins: Number(body.coins || 0),
    bonus_coins: Number(body.bonus_coins || 0),
    provider_charge_id: body.provider_charge_id ? String(body.provider_charge_id) : null,
    transaction_id: body.transaction_id ? String(body.transaction_id) : null,
    balance: Number(body.balance || 0),
    completed_at: body.completed_at ? String(body.completed_at) : null,
  };
}

function isNetworkishError(e: unknown): boolean {
  if (e instanceof TypeError) return true;
  const msg = e instanceof Error ? e.message : String(e || '');
  return /Failed to fetch|NetworkError|ERR_CONNECTION|connection.*closed|Load failed|network/i.test(msg);
}

/**
 * Ask server to pull Omise charge status and credit Gold if paid.
 * Retries with exponential backoff on transient network errors (no spam).
 */
export async function syncOmisePayment(
  paymentId: string,
  opts?: { maxAttempts?: number },
): Promise<OmisePaymentStatus> {
  const maxAttempts = opts?.maxAttempts ?? 4;
  let lastErr: unknown;
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    try {
      const token = await accessToken();
      const res = await fetch('/api/omise-sync-payment', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ payment_id: paymentId }),
      });
      const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      if (!res.ok || body.ok === false) {
        // retry ตัดสินจาก status (5xx/429 ชั่วคราว) ไม่ใช่จากข้อความ
        throw appErrorFromBody(res.status, body, { scope: 'topup' });
      }
      return getOmisePaymentStatus(paymentId);
    } catch (e) {
      lastErr = e;
      const status = e instanceof AppError ? (e.status ?? 0) : 0;
      const retryable = isNetworkishError(e) || status >= 500 || status === 429;
      if (!retryable || attempt >= maxAttempts - 1) throw e;
      const delay = Math.min(8000, 800 * (2 ** attempt)) + Math.floor(Math.random() * 200);
      await new Promise((r) => setTimeout(r, delay));
    }
  }
  throw lastErr instanceof Error ? lastErr : clientErr('PAY-109', 'OMISE_SYNC_FAILED');
}

/**
 * Server verifies charge belongs to the current user via gateway_payments.
 * Used by PayResultPage — never trust URL/path alone for success UI.
 */
export async function getOmisePaymentStatusByCharge(chargeId: string): Promise<OmisePaymentStatus> {
  const token = await accessToken();
  const q = new URLSearchParams({ charge: chargeId });
  const res = await fetch(`/api/omise-payment-status?${q}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok || body.ok === false) {
    throw appErrorFromBody(res.status, body, { scope: 'topup' });
  }
  return {
    ok: true,
    payment_id: String(body.payment_id || ''),
    status: String(body.status || 'checking'),
    pack_id: String(body.pack_id || ''),
    amount_thb: Number(body.amount_thb || 0),
    coins: Number(body.coins || 0),
    bonus_coins: Number(body.bonus_coins || 0),
    provider_charge_id: body.provider_charge_id ? String(body.provider_charge_id) : chargeId,
    transaction_id: body.transaction_id ? String(body.transaction_id) : null,
    balance: Number(body.balance || 0),
    completed_at: body.completed_at ? String(body.completed_at) : null,
    owned: body.owned !== false && String(body.status) !== 'checking',
  };
}
