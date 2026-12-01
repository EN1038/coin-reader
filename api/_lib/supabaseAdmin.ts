import { supabaseConfig } from './env';

type RpcResult = { data: unknown; error: string | null; status: number };

export async function supabaseRpc(
  fn: string,
  args: Record<string, unknown>,
  opts?: { userJwt?: string; service?: boolean },
): Promise<RpcResult> {
  const cfg = supabaseConfig();
  const useService = opts?.service !== false && !opts?.userJwt;
  const key = useService ? cfg.service : cfg.anon;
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
        : `RPC_FAILED:${res.status}`;
    return { data, error: msg, status: res.status };
  }
  return { data, error: null, status: res.status };
}

export async function supabaseAuthUser(jwt: string): Promise<{ id: string } | null> {
  const cfg = supabaseConfig();
  const res = await fetch(`${cfg.url}/auth/v1/user`, {
    headers: {
      apikey: cfg.anon,
      Authorization: `Bearer ${jwt}`,
    },
  });
  if (!res.ok) return null;
  const body = (await res.json()) as { id?: string };
  if (!body?.id) return null;
  return { id: body.id };
}
