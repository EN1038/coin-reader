import { getSupabase } from './supabase';

export type OmiseCreateChargeResult = {
  ok: true;
  payment_id: string;
  charge_id: string;
  amount_thb: number;
  coins: number;
  bonus_coins: number;
  status: string;
  qr_image: string | null;
  qr_url?: string | null;
  already_paid?: boolean;
  replayed?: boolean;
};

export type OmisePaymentStatus = {
  ok: true;
  payment_id: string;
  status: 'pending' | 'successful' | 'failed' | 'expired' | string;
  pack_id: string;
  amount_thb: number;
  coins: number;
  bonus_coins: number;
  provider_charge_id: string | null;
  transaction_id: string | null;
  balance: number;
  completed_at: string | null;
};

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
    // One more read after refresh path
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
      qr_image: null,
      replayed: true,
    };
  }

  const token = await accessToken();
  const res = await fetch('/api/omise-create-charge', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      payment_id: prepared.payment_id,
      pack_id: input.packId,
      client_request_id: input.clientRequestId,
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
      payment_id: String(body.payment_id || prepared.payment_id),
      charge_id: '',
      amount_thb: Number(prepared.amount_thb || 0),
      coins: Number(prepared.coins || 0),
      bonus_coins: Number(prepared.bonus_coins || 0),
      status: 'successful',
      qr_image: null,
      qr_url: null,
    };
  }

  let qrImage = body.qr_image ? String(body.qr_image) : null;
  const chargeId = String(body.charge_id || '');
  const qrUrl = body.qr_url ? String(body.qr_url) : (chargeId ? `/api/omise-qr?charge_id=${encodeURIComponent(chargeId)}` : null);

  // <img src> cannot send Authorization — fetch QR as blob when data URL missing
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
    payment_id: String(body.payment_id || prepared.payment_id),
    charge_id: chargeId,
    amount_thb: Number(body.amount_thb ?? prepared.amount_thb ?? 0),
    coins: Number(body.coins ?? prepared.coins ?? 0),
    bonus_coins: Number(body.bonus_coins ?? prepared.bonus_coins ?? 0),
    status: String(body.status || 'pending'),
    qr_image: qrImage,
    qr_url: qrUrl,
    replayed: Boolean(body.replayed),
  };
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

/** Ask server to pull Omise charge status and credit Gold if paid (covers missed webhooks). */
export async function syncOmisePayment(paymentId: string): Promise<OmisePaymentStatus> {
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
    throw new Error(String(body.error || `OMISE_SYNC_FAILED:${res.status}`));
  }
  // Always re-read canonical status/balance from DB after sync
  return getOmisePaymentStatus(paymentId);
}
