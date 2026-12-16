/**
 * เครื่องมือฝั่งเซิร์ฟเวอร์ของระบบ LINE (POST JSON { action, ... } + Authorization: Bearer <JWT ผู้ใช้>)
 *
 * แอดมิน (สิทธิ์ตรวจด้วย RPC ในนามผู้ใช้เอง ไม่เชื่อ client):
 *   admin_status        สถานะ env/โทเค็น/webhook ที่ LINE (แอดมินทุกระดับ)
 *   admin_sync_menu     สร้าง Rich menu ตามค่าที่บันทึกไว้ + อัปโหลดรูป + ตั้งเป็นเมนูหลัก (superadmin)
 *   admin_delete_menu   ลบ Rich menu (superadmin)
 * ผู้ใช้ที่ล็อกอิน:
 *   bind_email_request  ส่งรหัส 6 หลักไปอีเมลจริง (เฉพาะบัญชีที่สมัครด้วย LINE และยังไม่มีอีเมลจริง)
 *   bind_email_verify   ยืนยันรหัส → เปลี่ยนอีเมลบัญชีเป็นอีเมลจริง
 *   payout_otp_request  ส่งรหัส 6 หลักเพื่อยืนยันการถอนเงิน ไปอีเมลของบัญชี (ระบบเราเอง ไม่ใช้ Supabase OTP)
 *   payout_otp_verify   ตรวจรหัสถอนเงิน → ได้สิทธิ์ถอน 15 นาที (ใช้ได้ครั้งเดียวที่ request_payout)
 *
 * Env: LINE_CHANNEL_ACCESS_TOKEN, LINE_CHANNEL_SECRET, LINE_LOGIN_CHANNEL_ID/SECRET, APP_URL,
 *      RESEND_API_KEY + EMAIL_FROM (ผูกอีเมล/ถอนเงิน), EMAIL_BIND_SECRET (ไม่บังคับ — ตกไป LINE_STATE_SECRET / LINE_LOGIN_CHANNEL_SECRET)
 */
// Node runtime: LINE ตอบ "Invalid proxied address" เมื่อเรียกจาก Edge (ดู ADM-034)
export const config = { runtime: 'nodejs' };

import type { IncomingMessage, ServerResponse } from 'node:http';
import { env } from './_lib/env.js';
import { supabaseAuthUserStrict, supabaseRpc } from './_lib/supabaseAdmin.js';
import { adminSetUserEmail } from './_lib/supabaseAuthAdmin.js';
import { buildEmailBindMail, buildPayoutOtpMail, sendViaResend } from './_lib/authEmail.js';
import { buildRichMenuPayload, sha256Hex, type MenuButton } from './_lib/line.js';

const MAX_IMAGE_BYTES = 1_000_000; // LINE จำกัด 1 MB

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });
}

function appUrl(): string {
  return (env('APP_URL') || 'https://stockcomic.com').replace(/\/+$/, '');
}

const RPC_TOKENS = [
  'FORBIDDEN',
  'LOGIN_REQUIRED',
  'NOT_LINE_ONLY',
  'INVALID_EMAIL',
  'EMAIL_TAKEN',
  'TOO_FREQUENT',
  'CODE_INVALID',
  'NO_EMAIL',
] as const;

function rpcToken(message: string): string | null {
  return RPC_TOKENS.find((t) => message.includes(t)) ?? null;
}

function statusForToken(token: string): number {
  if (token === 'FORBIDDEN') return 403;
  if (token === 'LOGIN_REQUIRED') return 401;
  if (token === 'TOO_FREQUENT') return 429;
  if (token === 'EMAIL_TAKEN' || token === 'NOT_LINE_ONLY') return 409;
  return 400;
}

// ── LINE Messaging API helpers ──────────────────────────────────────────────
async function lineFetch(
  token: string,
  url: string,
  init: { method?: string; body?: BodyInit; contentType?: string } = {},
): Promise<{ ok: boolean; status: number; data: Record<string, unknown>; raw: string }> {
  const res = await fetch(url, {
    method: init.method ?? 'GET',
    headers: {
      Authorization: `Bearer ${token}`,
      ...(init.contentType ? { 'Content-Type': init.contentType } : {}),
    },
    body: init.body,
  });
  const text = await res.text();
  let data: Record<string, unknown> = {};
  try {
    const j = text ? JSON.parse(text) : {};
    if (j && typeof j === 'object') data = j as Record<string, unknown>;
  } catch {
    /* ไม่ใช่ JSON */
  }
  return { ok: res.ok, status: res.status, data, raw: text.slice(0, 500) };
}

/**
 * ตรวจรูปแบบของค่า LINE_CHANNEL_ACCESS_TOKEN โดยไม่เปิดเผยค่าจริง (บอกเฉพาะความยาวและสิ่งที่ผิดรูปแบบ)
 * ใช้ดูว่าค่าใน Vercel ถูกวางผิด เช่น มีช่องว่าง เครื่องหมายคำพูด หรือคำว่า Bearer
 */
function tokenShape(): string {
  const raw = process.env.LINE_CHANNEL_ACCESS_TOKEN ?? '';
  const t = raw.trim();
  const flags: string[] = [`ความยาว ${t.length}`];
  if (raw !== t) flags.push('มีช่องว่างหรือขึ้นบรรทัดใหม่หัวท้าย');
  if (/\s/.test(t)) flags.push('มีช่องว่างกลางค่า');
  if (/["'`]/.test(t)) flags.push('มีเครื่องหมายคำพูด');
  if (/^bearer\s/i.test(t)) flags.push('ขึ้นต้นด้วยคำว่า Bearer');
  if (/https?:|\/\//i.test(t)) flags.push('คล้าย URL');
  if (/[^\x21-\x7e]/.test(t)) flags.push('มีอักขระนอก ASCII');
  return flags.join(', ');
}

/** สรุปข้อความผิดพลาดที่ LINE ตอบกลับ (message + details) เพื่อแสดงแอดมิน — ไม่มีข้อมูลลับ ตัดความยาว */
function lineDetail(r: { status: number; data: Record<string, unknown>; raw: string }): string {
  const data = r.data;
  const parts: string[] = [];
  if (typeof data.message === 'string' && data.message) parts.push(data.message);
  if (Array.isArray(data.details)) {
    for (const d of data.details.slice(0, 5)) {
      if (!d || typeof d !== 'object') continue;
      const o = d as Record<string, unknown>;
      const p = [typeof o.property === 'string' ? o.property : '', typeof o.message === 'string' ? o.message : '']
        .filter(Boolean)
        .join(': ');
      if (p) parts.push(p);
    }
  }
  if (parts.length === 0) {
    // LINE ไม่มี message/details: แนบ body ดิบ (ถ้ามี) เพื่อดูสาเหตุ
    const raw = r.raw.replace(/\s+/g, ' ').trim();
    return raw ? `HTTP ${r.status} body: ${raw}`.slice(0, 300) : `HTTP ${r.status} (ไม่มี body)`;
  }
  return parts.join(' | ').slice(0, 300);
}

function b64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function sniffImage(bytes: Uint8Array): 'image/png' | 'image/jpeg' | null {
  if (bytes.length > 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
    return 'image/png';
  }
  if (bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  return null;
}

// ── actions: แอดมิน ─────────────────────────────────────────────────────────
async function adminStatus(jwt: string): Promise<Response> {
  const token = env('LINE_CHANNEL_ACCESS_TOKEN');
  const base = appUrl();
  const out: Record<string, unknown> = {
    env: {
      login_channel: Boolean(env('LINE_LOGIN_CHANNEL_ID') && env('LINE_LOGIN_CHANNEL_SECRET')),
      messaging_secret: Boolean(env('LINE_CHANNEL_SECRET')),
      messaging_token: Boolean(token),
      email_sender: Boolean(env('RESEND_API_KEY')),
    },
    app_url: base,
    token_shape: token ? tokenShape() : null,
    webhook_url: `${base}/api/line-webhook`,
    callback_url: `${base}/api/line-login`,
    bot: null,
    webhook: null,
  };
  void jwt;

  // Never throw out of this probe — admin CMS still needs env/URL rows even when LINE is down.
  if (token) {
    try {
      const info = await lineFetch(token, 'https://api.line.me/v2/bot/info');
      if (info.ok) {
        out.bot = {
          name: String(info.data.displayName ?? ''),
          basic_id: String(info.data.basicId ?? ''),
        };
      } else {
        out.bot_error = info.status === 401 ? 'TOKEN_INVALID' : `HTTP_${info.status}`;
      }
    } catch (e) {
      console.error('[line-tools] admin_status bot/info failed', e instanceof Error ? e.message : 'unknown');
      out.bot_error = 'UPSTREAM_UNREACHABLE';
    }
    try {
      const hook = await lineFetch(token, 'https://api.line.me/v2/bot/channel/webhook/endpoint');
      if (hook.ok) {
        out.webhook = {
          endpoint: String(hook.data.endpoint ?? ''),
          active: Boolean(hook.data.active),
        };
      }
    } catch (e) {
      console.error('[line-tools] admin_status webhook endpoint failed', e instanceof Error ? e.message : 'unknown');
    }
  }
  return json(200, out);
}

async function adminSyncMenu(body: { image_base64?: unknown }): Promise<Response> {
  const token = env('LINE_CHANNEL_ACCESS_TOKEN');
  if (!token) return json(503, { error: 'LINE_NOT_CONFIGURED' });
  if (typeof body.image_base64 !== 'string' || !body.image_base64) return json(400, { error: 'BAD_REQUEST' });

  let bytes: Uint8Array;
  try {
    bytes = b64ToBytes(body.image_base64.replace(/^data:[^,]+,/, ''));
  } catch {
    return json(400, { error: 'BAD_REQUEST' });
  }
  if (bytes.length === 0 || bytes.length > MAX_IMAGE_BYTES) return json(400, { error: 'IMAGE_TOO_LARGE' });
  const mime = sniffImage(bytes);
  if (!mime) return json(400, { error: 'IMAGE_BAD_TYPE' });

  const cfgRes = await supabaseRpc('line_get_config', {}, { service: true });
  if (cfgRes.error || !cfgRes.data) return json(500, { error: 'CONFIG_FAILED' });
  const cfg = cfgRes.data as { menu: MenuButton[]; menu_chat_bar_text: string; rich_menu_id: string };

  let payload: Record<string, unknown>;
  try {
    payload = buildRichMenuPayload(cfg.menu, cfg.menu_chat_bar_text, appUrl());
  } catch {
    return json(400, { error: 'INVALID_LINE_SETTINGS' });
  }

  const created = await lineFetch(token, 'https://api.line.me/v2/bot/richmenu', {
    method: 'POST',
    body: JSON.stringify(payload),
    contentType: 'application/json',
  });
  const newId = String(created.data.richMenuId ?? '');
  if (!created.ok || !newId) {
    // สรุป payload ที่ส่งไป (ไม่มี token) ไว้ใน Vercel logs เพื่อตรวจสาเหตุ
    // ทดสอบเพิ่ม (อ่านอย่างเดียว ไม่สร้าง/แก้ไขอะไรใน LINE): token เดียวกันเรียก endpoint อ่านได้หรือไม่
    const probe = await lineFetch(token, 'https://api.line.me/v2/bot/info');
    console.error(
      'LINE richmenu create failed',
      created.status,
      created.raw,
      JSON.stringify(payload),
      'bot/info probe',
      probe.status,
      probe.raw,
    );
    const probeText = probe.raw ? ` ${probe.raw.replace(/\s+/g, ' ').slice(0, 80)}` : '';
    const detail = `${lineDetail(created)} | ทดสอบ bot/info: HTTP ${probe.status}${probeText} | token: ${tokenShape()}`.slice(0, 400);
    return json(502, { error: 'LINE_API_FAILED', step: 'create', status: created.status, detail });
  }

  const cleanup = () =>
    lineFetch(token, `https://api.line.me/v2/bot/richmenu/${encodeURIComponent(newId)}`, { method: 'DELETE' });

  const uploaded = await lineFetch(
    token,
    `https://api-data.line.me/v2/bot/richmenu/${encodeURIComponent(newId)}/content`,
    { method: 'POST', body: bytes as unknown as BodyInit, contentType: mime },
  );
  if (!uploaded.ok) {
    await cleanup();
    return json(502, { error: 'LINE_API_FAILED', step: 'upload', status: uploaded.status, detail: lineDetail(uploaded) });
  }

  const setDefault = await lineFetch(
    token,
    `https://api.line.me/v2/bot/user/all/richmenu/${encodeURIComponent(newId)}`,
    { method: 'POST' },
  );
  if (!setDefault.ok) {
    await cleanup();
    return json(502, { error: 'LINE_API_FAILED', step: 'default', status: setDefault.status, detail: lineDetail(setDefault) });
  }

  // เมนูเดิม (ถ้ามี) ลบทิ้ง ไม่ให้สะสมจนเต็มโควตา
  if (cfg.rich_menu_id && cfg.rich_menu_id !== newId) {
    await lineFetch(token, `https://api.line.me/v2/bot/richmenu/${encodeURIComponent(cfg.rich_menu_id)}`, {
      method: 'DELETE',
    });
  }
  await supabaseRpc('line_set_rich_menu', { p_rich_menu_id: newId }, { service: true });
  return json(200, { ok: true, rich_menu_id: newId });
}

async function adminDeleteMenu(): Promise<Response> {
  const token = env('LINE_CHANNEL_ACCESS_TOKEN');
  if (!token) return json(503, { error: 'LINE_NOT_CONFIGURED' });
  const cfgRes = await supabaseRpc('line_get_config', {}, { service: true });
  const id = String((cfgRes.data as { rich_menu_id?: string } | null)?.rich_menu_id ?? '');
  if (id) {
    const del = await lineFetch(token, `https://api.line.me/v2/bot/richmenu/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
    // 404 = ถูกลบไปแล้วที่ LINE ถือว่าสำเร็จ
    if (!del.ok && del.status !== 404) return json(502, { error: 'LINE_API_FAILED', step: 'delete', status: del.status });
  }
  await supabaseRpc('line_set_rich_menu', { p_rich_menu_id: '' }, { service: true });
  return json(200, { ok: true });
}

// ── actions: ผูกอีเมลจริง ───────────────────────────────────────────────────
function bindSecret(): string | null {
  return env('EMAIL_BIND_SECRET') || env('LINE_STATE_SECRET') || env('LINE_LOGIN_CHANNEL_SECRET') || null;
}

function randomCode(): string {
  const buf = new Uint32Array(1);
  // ตัดส่วนเกินให้กระจายเท่ากันในช่วง 0–999999
  const limit = Math.floor(0x1_0000_0000 / 1_000_000) * 1_000_000;
  let n: number;
  do {
    crypto.getRandomValues(buf);
    n = buf[0]!;
  } while (n >= limit);
  return String(n % 1_000_000).padStart(6, '0');
}

async function bindEmailRequest(userId: string, body: { email?: unknown }): Promise<Response> {
  const secret = bindSecret();
  const apiKey = env('RESEND_API_KEY');
  if (!secret || !apiKey) return json(503, { error: 'EMAIL_NOT_CONFIGURED' });

  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  if (!email) return json(400, { error: 'INVALID_EMAIL' });

  const code = randomCode();
  const hash = await sha256Hex(`${secret}:${userId}:${code}`);
  const created = await supabaseRpc(
    'email_bind_create',
    { p_user: userId, p_email: email, p_code_hash: hash },
    { service: true },
  );
  if (created.error) {
    const t = rpcToken(created.error);
    if (t) return json(statusForToken(t), { error: t });
    console.error('[line-tools] bind create failed', created.error);
    return json(500, { error: 'SERVER_ERROR' });
  }

  const mail = buildEmailBindMail(email, code);
  if (!mail) return json(400, { error: 'INVALID_EMAIL' });
  const from = env('EMAIL_FROM') || env('AUTH_EMAIL_FROM') || 'Stock Comic <noreply@stockcomic.com>';
  let ok = true;
  let err = '';
  try {
    await sendViaResend({ apiKey, from, to: mail.to, subject: mail.subject, html: mail.html, text: mail.text });
  } catch (e) {
    ok = false;
    err = e instanceof Error ? e.message.slice(0, 200) : 'SEND_FAILED';
  }
  // บันทึกประวัติการส่ง (ไม่เก็บรหัส)
  await supabaseRpc(
    'email_record_direct',
    { p_type: 'auth.email_bind', p_email: email, p_user: userId, p_subject: mail.subject, p_ok: ok, p_error: err },
    { service: true },
  );
  if (!ok) return json(502, { error: 'EMAIL_SEND_FAILED' });
  return json(200, { ok: true });
}

async function bindEmailVerify(userId: string, body: { code?: unknown }): Promise<Response> {
  const secret = bindSecret();
  if (!secret) return json(503, { error: 'EMAIL_NOT_CONFIGURED' });
  const code = typeof body.code === 'string' ? body.code.trim() : '';
  if (!/^\d{6}$/.test(code)) return json(400, { error: 'CODE_INVALID' });

  const hash = await sha256Hex(`${secret}:${userId}:${code}`);
  const v = await supabaseRpc('email_bind_verify', { p_user: userId, p_code_hash: hash }, { service: true });
  if (v.error) {
    const t = rpcToken(v.error);
    if (t) return json(statusForToken(t), { error: t });
    console.error('[line-tools] bind verify failed', v.error);
    return json(500, { error: 'SERVER_ERROR' });
  }
  const email = String(v.data ?? '');
  if (!email) return json(500, { error: 'SERVER_ERROR' });

  try {
    await adminSetUserEmail(userId, email);
  } catch (e) {
    const msg = e instanceof Error ? e.message : '';
    if (/already|registered|exists|duplicate/i.test(msg)) return json(409, { error: 'EMAIL_TAKEN' });
    console.error('[line-tools] set email failed', msg);
    return json(500, { error: 'SERVER_ERROR' });
  }
  return json(200, { ok: true, email });
}

// ── actions: รหัส OTP ถอนเงิน (ระบบเราสร้าง/ส่ง/ตรวจเอง) ─────────────────────
// hash แยก namespace ('payout') จากรหัสผูกอีเมล เพื่อไม่ให้รหัสชนิดหนึ่งใช้แทนอีกชนิดได้
async function payoutOtpRequest(userId: string): Promise<Response> {
  const secret = bindSecret();
  const apiKey = env('RESEND_API_KEY');
  if (!secret || !apiKey) return json(503, { error: 'EMAIL_NOT_CONFIGURED' });

  const code = randomCode();
  const hash = await sha256Hex(`${secret}:payout:${userId}:${code}`);
  const created = await supabaseRpc('payout_otp_create', { p_user: userId, p_code_hash: hash }, { service: true });
  if (created.error) {
    const t = rpcToken(created.error);
    if (t) return json(statusForToken(t), { error: t });
    console.error('[line-tools] payout otp create failed', created.error);
    return json(500, { error: 'SERVER_ERROR' });
  }

  // RPC คืนอีเมลของบัญชี (เป็นอีเมลจริงเสมอ — อีเมลสำรองของ LINE ถูกปฏิเสธใน RPC)
  const email = typeof created.data === 'string' ? created.data.trim() : '';
  const mail = email ? buildPayoutOtpMail(email, code) : null;
  if (!mail) return json(400, { error: 'NO_EMAIL' });

  const from = env('EMAIL_FROM') || env('AUTH_EMAIL_FROM') || 'Stock Comic <noreply@stockcomic.com>';
  let ok = true;
  let err = '';
  try {
    await sendViaResend({ apiKey, from, to: mail.to, subject: mail.subject, html: mail.html, text: mail.text });
  } catch (e) {
    ok = false;
    err = e instanceof Error ? e.message.slice(0, 200) : 'SEND_FAILED';
  }
  // บันทึกประวัติการส่ง (ไม่เก็บรหัส)
  await supabaseRpc(
    'email_record_direct',
    { p_type: 'auth.payout_otp', p_email: email, p_user: userId, p_subject: mail.subject, p_ok: ok, p_error: err },
    { service: true },
  );
  if (!ok) return json(502, { error: 'EMAIL_SEND_FAILED' });
  return json(200, { ok: true });
}

async function payoutOtpVerify(userId: string, body: { code?: unknown }): Promise<Response> {
  const secret = bindSecret();
  if (!secret) return json(503, { error: 'EMAIL_NOT_CONFIGURED' });
  const code = typeof body.code === 'string' ? body.code.trim() : '';
  if (!/^\d{6}$/.test(code)) return json(400, { error: 'CODE_INVALID' });

  const hash = await sha256Hex(`${secret}:payout:${userId}:${code}`);
  const v = await supabaseRpc('payout_otp_verify', { p_user: userId, p_code_hash: hash }, { service: true });
  if (v.error) {
    const t = rpcToken(v.error);
    if (t) return json(statusForToken(t), { error: t });
    console.error('[line-tools] payout otp verify failed', v.error);
    return json(500, { error: 'SERVER_ERROR' });
  }
  return json(200, { ok: true });
}

// ── entry ───────────────────────────────────────────────────────────────────
async function webHandler(req: Request): Promise<Response> {
  if (req.method !== 'POST') return json(405, { error: 'METHOD_NOT_ALLOWED' });

  const jwt = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
  const user = jwt ? await supabaseAuthUserStrict(jwt) : null;
  if (!user) return json(401, { error: 'LOGIN_REQUIRED' });

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return json(400, { error: 'BAD_REQUEST' });
  }
  const action = typeof body.action === 'string' ? body.action : '';

  try {
    if (action === 'bind_email_request') return await bindEmailRequest(user.id, body);
    if (action === 'bind_email_verify') return await bindEmailVerify(user.id, body);
    if (action === 'payout_otp_request') return await payoutOtpRequest(user.id);
    if (action === 'payout_otp_verify') return await payoutOtpVerify(user.id, body);

    if (action === 'admin_status' || action === 'admin_sync_menu' || action === 'admin_delete_menu') {
      // สิทธิ์: เรียก RPC ด้วย JWT ของผู้ใช้เอง — ไม่ใช่แอดมิน/ไม่ใช่ superadmin ฐานข้อมูลจะปฏิเสธ
      if (action === 'admin_status') {
        const chk = await supabaseRpc('admin_line_get_settings', {}, { userJwt: jwt });
        if (chk.error) return json(403, { error: 'FORBIDDEN' });
        return await adminStatus(jwt);
      }
      const can = await supabaseRpc('admin_line_can_manage', {}, { userJwt: jwt });
      if (can.error || can.data !== true) return json(403, { error: 'FORBIDDEN' });
      return action === 'admin_sync_menu' ? await adminSyncMenu(body) : await adminDeleteMenu();
    }
    return json(400, { error: 'UNKNOWN_ACTION' });
  } catch (e) {
    console.error('[line-tools] failed', action, e instanceof Error ? e.message : 'unknown');
    return json(500, { error: 'SERVER_ERROR' });
  }
}

// ── Node runtime adapter ────────────────────────────────────────────────────
// Vercel Node ส่ง (IncomingMessage, ServerResponse) — แปลงเป็น Request/Response ให้ webHandler ใช้ต่อ
async function readNodeBody(req: IncomingMessage & { body?: unknown }): Promise<BodyInit | undefined> {
  if (req.method === 'GET' || req.method === 'HEAD') return undefined;
  const pre = req.body;
  if (pre !== undefined && pre !== null) {
    if (typeof pre === 'string') return pre;
    if (pre instanceof Uint8Array) return pre as unknown as BodyInit;
    return JSON.stringify(pre);
  }
  const chunks: Uint8Array[] = [];
  for await (const chunk of req) chunks.push(chunk as Uint8Array);
  if (chunks.length === 0) return undefined;
  return Buffer.concat(chunks) as unknown as BodyInit;
}

export default async function handler(req: IncomingMessage & { body?: unknown }, res: ServerResponse): Promise<void> {
  const headers = new Headers();
  for (const [k, v] of Object.entries(req.headers)) {
    if (v == null) continue;
    if (Array.isArray(v)) for (const x of v) headers.append(k, x);
    else headers.set(k, String(v));
  }
  headers.delete('content-length');
  const init: RequestInit = { method: req.method, headers };
  const body = await readNodeBody(req);
  if (body !== undefined) init.body = body;
  const url = `https://${req.headers.host || 'localhost'}${req.url || '/'}`;
  const webRes = await webHandler(new Request(url, init));
  res.statusCode = webRes.status;
  webRes.headers.forEach((v, k) => res.setHeader(k, v));
  res.end(Buffer.from(await webRes.arrayBuffer()));
}
