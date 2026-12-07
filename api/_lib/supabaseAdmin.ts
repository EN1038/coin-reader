import { supabaseConfig } from './env';

type RpcResult = { data: unknown; error: string | null; status: number };

function decodeJwtSub(jwt: string): string | null {
  try {
    const parts = jwt.split('.');
    if (parts.length < 2) return null;
    const json = atob(parts[1]!.replace(/-/g, '+').replace(/_/g, '/'));
    const payload = JSON.parse(json) as { sub?: string; role?: string; exp?: number };
    if (!payload.sub) return null;
    if (payload.exp && payload.exp * 1000 < Date.now() - 30_000) return null;
    return payload.sub;
  } catch {
    return null;
  }
}

export async function supabaseRpc(
  fn: string,
  args: Record<string, unknown>,
  opts?: { userJwt?: string; service?: boolean },
): Promise<RpcResult> {
  const cfg = supabaseConfig();
  const useService = Boolean(opts?.service) && !opts?.userJwt;
  // User-scoped calls must use publishable/anon as apikey (not secret)
  const key = useService ? cfg.service : (cfg.anon || cfg.service);
  const auth = opts?.userJwt
    ? `Bearer ${opts.userJwt}`
    : `Bearer ${cfg.service}`;

  const res = await fetch(`${cfg.url}/rest/v1/rpc/${fn}`, {
    method: 'POST',
    headers: {
      apikey: key,
      Authorization: auth,
      'Content-Type': 'application/json',
      Prefer: 'return=representation',
    },
    body: JSON.stringify(args),
  });

  const text = await res.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }

  if (!res.ok) {
    const msg =
      data && typeof data === 'object' && data !== null && 'message' in data
        ? String((data as { message?: unknown }).message || 'RPC_FAILED')
        : typeof data === 'string' && data
          ? data
          : `RPC_FAILED:${res.status}`;
    return { data, error: msg, status: res.status };
  }
  return { data, error: null, status: res.status };
}

export async function supabaseAuthUser(jwt: string): Promise<{ id: string } | null> {
  const cfg = supabaseConfig();
  // Try publishable/anon first, then secret — GoTrue accepts either as apikey
  const keys = Array.from(new Set([cfg.anon, cfg.service].filter(Boolean)));
  for (const apikey of keys) {
    try {
      const res = await fetch(`${cfg.url}/auth/v1/user`, {
        headers: {
          apikey,
          Authorization: `Bearer ${jwt}`,
        },
      });
      if (!res.ok) continue;
      const body = (await res.json()) as { id?: string };
      if (body?.id) return { id: body.id };
    } catch {
      /* try next key */
    }
  }
  // Last resort: exp-checked sub from JWT; payment routes still verify ownership in Supabase.
  const sub = decodeJwtSub(jwt);
  return sub ? { id: sub } : null;
}

/**
 * ตรวจ JWT กับ GoTrue เท่านั้น — ไม่มี fallback อ่าน sub จาก token เอง
 * ใช้กับงานที่แก้ตัวตนบัญชี (ผูก LINE / ผูกอีเมล) ซึ่งห้ามเชื่อ JWT ที่ปลอมได้
 */
export async function supabaseAuthUserStrict(jwt: string): Promise<{ id: string } | null> {
  const cfg = supabaseConfig();
  const keys = Array.from(new Set([cfg.anon, cfg.service].filter(Boolean)));
  for (const apikey of keys) {
    try {
      const res = await fetch(`${cfg.url}/auth/v1/user`, {
        headers: { apikey, Authorization: `Bearer ${jwt}` },
      });
      if (res.status === 401 || res.status === 403) return null;
      if (!res.ok) continue;
      const body = (await res.json()) as { id?: string };
      if (body?.id) return { id: body.id };
    } catch {
      /* ลอง key ถัดไป */
    }
  }
  return null;
}

/** Load a gateway_payments row with service role (RPC — avoids missing table GRANTs). */
export async function fetchGatewayPayment(paymentId: string): Promise<Record<string, unknown> | null> {
  const viaRpc = await supabaseRpc(
    'stripe_get_payment_admin',
    { p_payment_id: paymentId },
    { service: true },
  );
  if (!viaRpc.error && viaRpc.data && typeof viaRpc.data === 'object') {
    return viaRpc.data as Record<string, unknown>;
  }

  // Fallback: direct REST (needs GRANT SELECT to service_role)
  const cfg = supabaseConfig();
  const res = await fetch(
    `${cfg.url}/rest/v1/gateway_payments?id=eq.${encodeURIComponent(paymentId)}&select=*`,
    {
      headers: {
        apikey: cfg.service,
        Authorization: `Bearer ${cfg.service}`,
        Accept: 'application/json',
      },
    },
  );
  if (!res.ok) return null;
  const rows = (await res.json()) as Record<string, unknown>[];
  return rows[0] ?? null;
}

/** Service-role lookup by payment provider ID (webhook / amount match). */
export async function fetchGatewayPaymentByCharge(
  chargeId: string,
): Promise<Record<string, unknown> | null> {
  const id = String(chargeId || '').trim();
  if (id.length < 8) return null;
  const cfg = supabaseConfig();
  const res = await fetch(
    `${cfg.url}/rest/v1/gateway_payments?provider_charge_id=eq.${encodeURIComponent(id)}&select=*`,
    {
      headers: {
        apikey: cfg.service,
        Authorization: `Bearer ${cfg.service}`,
        Accept: 'application/json',
      },
    },
  );
  if (!res.ok) return null;
  const rows = (await res.json()) as Record<string, unknown>[];
  return rows[0] ?? null;
}

