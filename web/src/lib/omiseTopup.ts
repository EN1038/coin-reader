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
  const { data, error } = await sb.auth.getSession();
  if (error) throw error;
  const token = data.session?.access_token;
  if (!token) throw new Error('LOGIN_REQUIRED');
  return token;
}

function apiBase(): string {
  // Same-origin on prod / Vite proxy-less; absolute only if needed later
  return '';
}

export async function createOmisePromptPayCharge(input: {
  packId: string;
  clientRequestId: string;
}): Promise<OmiseCreateChargeResult> {
  const token = await accessToken();
  const res = await fetch(`${apiBase()}/api/omise-create-charge`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      pack_id: input.packId,
      client_request_id: input.clientRequestId,
    }),
  });
  const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok || body.ok === false) {
    throw new Error(String(body.error || `OMISE_CREATE_FAILED:${res.status}`));
  }
  if (body.already_paid) {
    return {
      ok: true,
      already_paid: true,
      payment_id: String(body.payment_id),
      charge_id: '',
      amount_thb: 0,
      coins: 0,
      bonus_coins: 0,
      status: 'successful',
      qr_image: null,
    };
  }
  return {
    ok: true,
    payment_id: String(body.payment_id),
    charge_id: String(body.charge_id || ''),
    amount_thb: Number(body.amount_thb || 0),
    coins: Number(body.coins || 0),
    bonus_coins: Number(body.bonus_coins || 0),
    status: String(body.status || 'pending'),
    qr_image: body.qr_image ? String(body.qr_image) : null,
    replayed: Boolean(body.replayed),
  };
}

export async function getOmisePaymentStatus(paymentId: string): Promise<OmisePaymentStatus> {
  const token = await accessToken();
  const res = await fetch(
    `${apiBase()}/api/omise-payment-status?payment_id=${encodeURIComponent(paymentId)}`,
    {
      headers: { Authorization: `Bearer ${token}` },
    },
  );
  const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok || body.ok === false) {
    throw new Error(String(body.error || `OMISE_STATUS_FAILED:${res.status}`));
  }
  return {
    ok: true,
    payment_id: String(body.payment_id),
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
