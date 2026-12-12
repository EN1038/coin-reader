/**
 * Email worker — ดึงคิวจาก email_log แล้วส่งผ่าน Resend
 *
 * เรียกอัตโนมัติทุกนาทีจาก Supabase Cron หรือเรียกด้วยมือ ด้วย
 *   Authorization: Bearer <CRON_SECRET>
 *
 * Env (Vercel):
 *   CRON_SECRET       ต้องตั้ง (ไม่ตั้ง = ปฏิเสธทุกคำขอ)
 *   RESEND_API_KEY    API key ของ Resend
 *   EMAIL_FROM        (ไม่บังคับ) ตกไปที่ AUTH_EMAIL_FROM แล้วค่อย default
 *   APP_URL           (ไม่บังคับ) default https://stockcomic.com
 *
 * ทำงานทีละรอบ: สร้างเมลเตือนเหรียญฟรีใกล้หมดอายุ → หยิบคิว → ส่งทีละฉบับ (เว้นช่วงเพราะ Resend จำกัด ~2 req/s)
 */
export const config = { runtime: 'edge' };

import { env } from './_lib/env';
import { supabaseRpc } from './_lib/supabaseAdmin';
import { renderEventEmail, sendViaResend } from './_lib/authEmail';

const JSON_HEADERS = { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' };
const BATCH = 12;
const SEND_GAP_MS = 600;

interface ClaimedEmail {
  id: string;
  type_key: string;
  email: string;
  name: string | null;
  payload: Record<string, unknown> | null;
  attempts: number;
}

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: JSON_HEADERS });
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

/** เทียบแบบเวลาคงที่ กัน timing attack */
function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function authorized(req: Request): boolean {
  const secret = env('CRON_SECRET');
  if (!secret) return false;
  const got = req.headers.get('authorization') || '';
  return safeEqual(got, `Bearer ${secret}`);
}

async function mark(id: string, ok: boolean, subject: string, error: string): Promise<void> {
  const r = await supabaseRpc(
    'email_mark_result',
    { p_id: id, p_ok: ok, p_subject: subject, p_error: error },
    { service: true },
  );
  if (r.error) console.error('[email-worker] mark failed', id, r.error);
}

export default async function handler(req: Request): Promise<Response> {
  if (req.method !== 'GET' && req.method !== 'POST') return json(405, { error: 'METHOD_NOT_ALLOWED' });
  if (!authorized(req)) return json(401, { error: 'UNAUTHORIZED' });

  const apiKey = env('RESEND_API_KEY');
  if (!apiKey) return json(500, { error: 'EMAIL_NOT_CONFIGURED' });

  const from = env('EMAIL_FROM') || env('AUTH_EMAIL_FROM') || 'Stock Comic <noreply@stockcomic.com>';
  const appUrl = env('APP_URL') || 'https://stockcomic.com';

  // 1) สร้างเมลเตือนเหรียญฟรีใกล้หมดอายุ (ซ้ำไม่ได้ เพราะมี dedupe_key)
  let reminders = 0;
  const rem = await supabaseRpc('enqueue_free_coin_expiring', { p_hours: 24 }, { service: true });
  if (rem.error) console.error('[email-worker] enqueue reminders failed', rem.error);
  else reminders = Number(rem.data) || 0;

  // 2) หยิบคิว
  const claim = await supabaseRpc('email_claim_batch', { p_limit: BATCH }, { service: true });
  if (claim.error) {
    console.error('[email-worker] claim failed', claim.error);
    return json(500, { error: 'CLAIM_FAILED' });
  }
  const items = Array.isArray(claim.data) ? (claim.data as ClaimedEmail[]) : [];

  // 3) ส่งทีละฉบับ
  let sent = 0;
  let failed = 0;
  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    const mail = renderEventEmail(item.type_key, item.payload ?? {}, {
      name: item.name ?? '',
      appUrl,
    });
    if (!mail) {
      failed++;
      await mark(item.id, false, '', 'TEMPLATE_NOT_FOUND');
      continue;
    }
    try {
      await sendViaResend({ apiKey, from, to: item.email, subject: mail.subject, html: mail.html, text: mail.text });
      sent++;
      await mark(item.id, true, mail.subject, '');
    } catch (e) {
      failed++;
      await mark(item.id, false, mail.subject, e instanceof Error ? e.message.slice(0, 200) : 'SEND_FAILED');
    }
    if (i < items.length - 1) await sleep(SEND_GAP_MS);
  }

  return json(200, { ok: true, reminders, claimed: items.length, sent, failed });
}
