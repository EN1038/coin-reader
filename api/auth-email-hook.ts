/**
 * Supabase Send Email Hook — ส่งเมลยืนยันตัวตนผ่าน Resend
 *
 * ตั้งค่าใน Supabase: Authentication → Hooks → Send Email → URL:
 *   https://stockcomic.com/api/auth-email-hook
 *   (secret ได้จากหน้าเดียวกัน รูปแบบ v1,whsec_...)
 *
 * Env (Vercel):
 *   AUTH_EMAIL_HOOK_SECRET  secret จาก Supabase Hook
 *   RESEND_API_KEY          API key ของ Resend (ต้องเป็น key ที่ใช้ได้กับโดเมนผู้ส่ง)
 *   AUTH_EMAIL_FROM         (ไม่บังคับ) default: Stock Comic <noreply@stockcomic.com>
 *   SUPABASE_URL            ใช้สร้างลิงก์ verify ของ recovery / invite
 */
export const config = { runtime: 'edge' };

import { env, supabaseConfig } from './_lib/env';
import { buildAuthEmail, sendViaResend, type AuthHookPayload } from './_lib/authEmail';
import { verifyStandardWebhook } from './_lib/standardWebhooks';
import { supabaseRpc } from './_lib/supabaseAdmin';

const JSON_HEADERS = { 'Content-Type': 'application/json' };
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** บันทึกประวัติการส่ง (ไม่เก็บ token/ลิงก์) — พังก็ไม่กระทบการส่งเมล */
async function recordAuthEmail(
  type: string,
  email: string,
  userId: string | null,
  subject: string,
  ok: boolean,
  error: string,
): Promise<void> {
  try {
    await supabaseRpc(
      'email_record_direct',
      { p_type: type, p_email: email, p_user: userId, p_subject: subject, p_ok: ok, p_error: error },
      { service: true },
    );
  } catch {
    // ignore
  }
}

/** Supabase คาดหวังรูปแบบ error นี้เมื่อ hook ล้มเหลว */
function hookError(status: number, message: string): Response {
  return new Response(JSON.stringify({ error: { http_code: status, message } }), {
    status,
    headers: JSON_HEADERS,
  });
}

export default async function handler(req: Request): Promise<Response> {
  if (req.method === 'GET') {
    return new Response(JSON.stringify({ ok: true, service: 'auth-email-hook' }), { status: 200, headers: JSON_HEADERS });
  }
  if (req.method !== 'POST') return hookError(405, 'METHOD_NOT_ALLOWED');

  const secret = env('AUTH_EMAIL_HOOK_SECRET');
  const apiKey = env('RESEND_API_KEY');
  if (!secret || !apiKey) return hookError(500, 'EMAIL_NOT_CONFIGURED');

  // ต้องอ่านเป็น text ก่อน เพราะลายเซ็นคำนวณจาก body ดิบ
  const body = await req.text();
  const verified = await verifyStandardWebhook({
    secret,
    id: req.headers.get('webhook-id'),
    timestamp: req.headers.get('webhook-timestamp'),
    signature: req.headers.get('webhook-signature'),
    body,
  });
  if (!verified) return hookError(401, 'INVALID_SIGNATURE');

  let payload: AuthHookPayload;
  try {
    payload = JSON.parse(body) as AuthHookPayload;
  } catch {
    return hookError(400, 'INVALID_JSON');
  }

  let supabaseUrl: string;
  try {
    supabaseUrl = supabaseConfig().url;
  } catch {
    return hookError(500, 'EMAIL_NOT_CONFIGURED');
  }

  const mail = buildAuthEmail(payload, supabaseUrl);
  if (!mail) return hookError(400, 'UNSUPPORTED_OR_INCOMPLETE_EMAIL');

  const logType = `auth.${payload.email_data?.email_action_type ?? ''}`;
  const userId = payload.user?.id && UUID_RE.test(payload.user.id) ? payload.user.id : null;

  try {
    await sendViaResend({
      apiKey,
      from: env('AUTH_EMAIL_FROM') || 'Stock Comic <noreply@stockcomic.com>',
      to: mail.to,
      subject: mail.subject,
      html: mail.html,
      text: mail.text,
    });
  } catch (e) {
    // ไม่ส่ง token หรือรายละเอียดผู้รับกลับไป
    const code = e instanceof Error ? e.message.slice(0, 200) : 'unknown';
    console.error('[auth-email-hook] send failed', code);
    await recordAuthEmail(logType, mail.to, userId, mail.subject, false, code);
    return hookError(502, 'SEND_FAILED');
  }
  await recordAuthEmail(logType, mail.to, userId, mail.subject, true, '');

  // Supabase ต้องการ body เป็น JSON object ว่างเมื่อสำเร็จ
  return new Response('{}', { status: 200, headers: JSON_HEADERS });
}
