import { supabaseConfig } from './env.js';

// เรียก GoTrue Admin API ด้วย service role — ใช้ใน api/ เท่านั้น ห้ามให้ browser เรียก

function headers(extra?: Record<string, string>): Record<string, string> {
  const { service } = supabaseConfig();
  return {
    apikey: service,
    Authorization: `Bearer ${service}`,
    'Content-Type': 'application/json',
    ...extra,
  };
}

async function readJson(res: Response): Promise<Record<string, unknown>> {
  const text = await res.text();
  try {
    const j = text ? JSON.parse(text) : {};
    return j && typeof j === 'object' ? (j as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

function errText(body: Record<string, unknown>, status: number): string {
  const m = body.msg ?? body.message ?? body.error_description ?? body.error;
  return typeof m === 'string' && m ? m : `AUTH_ADMIN_${status}`;
}

/** สร้างผู้ใช้ใหม่ (ยืนยันอีเมลแล้ว เพราะไม่มีการส่งเมลจริง) คืน user id */
export async function adminCreateUser(input: {
  email: string;
  displayName: string;
  lineUserId: string;
}): Promise<string> {
  const { url } = supabaseConfig();
  const res = await fetch(`${url}/auth/v1/admin/users`, {
    method: 'POST',
    headers: headers(),
    body: JSON.stringify({
      email: input.email,
      email_confirm: true,
      user_metadata: { display_name: input.displayName, signup_provider: 'line' },
      app_metadata: { signup_provider: 'line' },
    }),
  });
  const body = await readJson(res);
  if (!res.ok || typeof body.id !== 'string') throw new Error(errText(body, res.status));
  return body.id;
}

/** ออกโทเค็นแบบใช้ครั้งเดียวให้เบราว์เซอร์แลกเป็น session ด้วย verifyOtp({ token_hash, type: 'magiclink' }) */
export async function adminMagicLinkTokenHash(email: string): Promise<string> {
  const { url } = supabaseConfig();
  const res = await fetch(`${url}/auth/v1/admin/generate_link`, {
    method: 'POST',
    headers: headers(),
    body: JSON.stringify({ type: 'magiclink', email }),
  });
  const body = await readJson(res);
  const props = (body.properties ?? {}) as Record<string, unknown>;
  const hash = body.hashed_token ?? props.hashed_token;
  if (!res.ok || typeof hash !== 'string' || !hash) throw new Error(errText(body, res.status));
  return hash;
}

/** เปลี่ยนอีเมลของผู้ใช้เป็นอีเมลที่ยืนยันแล้ว */
export async function adminSetUserEmail(userId: string, email: string): Promise<void> {
  const { url } = supabaseConfig();
  const res = await fetch(`${url}/auth/v1/admin/users/${encodeURIComponent(userId)}`, {
    method: 'PUT',
    headers: headers(),
    body: JSON.stringify({ email, email_confirm: true }),
  });
  if (!res.ok) throw new Error(errText(await readJson(res), res.status));
}

/** ตั้งชื่อที่แสดงของโปรไฟล์ที่เพิ่งสร้าง (ไม่สำเร็จก็ไม่เป็นไร ผู้ใช้แก้เองได้) */
export async function setProfileDisplayName(userId: string, name: string): Promise<void> {
  const { url, service } = supabaseConfig();
  const clean = name.trim().slice(0, 80);
  if (!clean) return;
  await fetch(`${url}/rest/v1/profiles?id=eq.${encodeURIComponent(userId)}`, {
    method: 'PATCH',
    headers: {
      apikey: service,
      Authorization: `Bearer ${service}`,
      'Content-Type': 'application/json',
      Prefer: 'return=minimal',
    },
    body: JSON.stringify({ display_name: clean }),
  }).catch(() => undefined);
}
