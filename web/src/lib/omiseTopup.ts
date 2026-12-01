import { getSupabase } from './supabase';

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

/** Thai copy for Omise failure_code (keep in sync with api/_lib/omise.ts). */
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
    failed: 'การชำระไม่สำเร็จ',
    expired: 'QR หมดอายุ กรุณาสร้างใหม่',
  };
  return map[code] || fallback;
}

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
  if (!sb) throw new Error('SUPABASE_UNAVAILABLE');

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

  if (!token) throw new Error('LOGIN_REQUIRED');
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

/** Prepare pending payment via Supabase RPC (same auth path as wallet/packs). */
async function prepareTopup(packId: string, clientRequestId: string): Promise<PrepareRow> {
  const sb = getSupabase();
  if (!sb) throw new Error('SUPABASE_UNAVAILABLE');
  const { data, error } = await sb.rpc('omise_prepare_topup', {
    p_pack: packId,
    p_client_request_id: clientRequestId,
  });
  if (error) throw new Error(error.message || 'PREPARE_FAILED');
  const row = data as PrepareRow;
  if (!row?.payment_id) throw new Error('PREPARE_FAILED');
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
    const hint = body.hint ? ` — ${String(body.hint)}` : '';
    throw new Error(String(body.error || `OMISE_CREATE_FAILED:${res.status}`) + hint);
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
  packId: string;
  clientRequestId: string;
}): Promise<OmiseCreateChargeResult> {
  const prepared = await prepareTopup(input.packId, input.clientRequestId);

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
  if (!sb) throw new Error('SUPABASE_UNAVAILABLE');
  const { data, error } = await sb.rpc('omise_get_payment_status', {
    p_payment_id: paymentId,
  });
  if (error) throw new Error(error.message || 'OMISE_STATUS_FAILED');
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
        // 5xx / 502 may be transient; 4xx (except 429) are not
        if (res.status >= 500 || res.status === 429) {
          throw new Error(String(body.error || `OMISE_SYNC_FAILED:${res.status}`));
        }
        throw new Error(String(body.error || `OMISE_SYNC_FAILED:${res.status}`));
      }
      return getOmisePaymentStatus(paymentId);
    } catch (e) {
      lastErr = e;
      const retryable = isNetworkishError(e)
        || /OMISE_SYNC_FAILED:5|OMISE_SYNC_FAILED:429|RETRIEVE_FAILED|502|503/i.test(
          e instanceof Error ? e.message : '',
        );
      if (!retryable || attempt >= maxAttempts - 1) throw e;
      const delay = Math.min(8000, 800 * (2 ** attempt)) + Math.floor(Math.random() * 200);
      await new Promise((r) => setTimeout(r, delay));
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error('OMISE_SYNC_FAILED');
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
    throw new Error(String(body.error || `OMISE_STATUS_FAILED:${res.status}`));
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
