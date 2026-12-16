/**
 * LINE Official Account webhook (Messaging API)
 *   ตั้ง Webhook URL ที่ LINE Developers เป็น  https://<โดเมน>/api/line-webhook  แล้วเปิด "Use webhook"
 *
 * Env (Vercel):
 *   LINE_CHANNEL_SECRET         ตรวจลายเซ็น X-Line-Signature (ไม่ตั้ง = ปฏิเสธทุกคำขอ)
 *   LINE_CHANNEL_ACCESS_TOKEN   ใช้ตอบกลับ (Reply API ฟรี) และดึงชื่อโปรไฟล์
 *
 * พฤติกรรม (ตั้งค่าได้ที่ /admin/line):
 *   follow          → บันทึกผู้ติดต่อ + ตอบข้อความต้อนรับ
 *   เมนูแบบมีขั้นตอน (เปิดที่ /admin/line) → ตอบตามโหนดพร้อมปุ่ม Quick Reply ไม่เก็บเข้ากล่อง
 *       "คุยกับแอดมิน" / ปุ่มที่ตั้งเป็น human → เข้ากล่องข้อความแอดมิน และตอบรับเสมอ
 *   ข้อความตรงปุ่มเมนู "สอบถาม" → ตอบคำแนะนำ ไม่เก็บเข้ากล่อง (ถ้าเปิดเมนูแบบมีขั้นตอน → ไปเมนูหลัก)
 *   ข้อความตรงคีย์เวิร์ด → ตอบอัตโนมัติ เก็บเป็น "จัดการแล้ว"
 *   ข้อความอื่น     → เข้ากล่องข้อความแอดมิน + ตอบรับอัตโนมัติ (ไม่เกิน 1 ครั้ง/30 นาที/คน)
 *   แอดมินตอบลูกค้าใน LINE OA Manager (ไม่ใช้ Push API จึงไม่เสียโควตาข้อความ)
 *
 * ตอบ 200 เสมอเมื่อลายเซ็นถูก ยกเว้นบันทึกลง DB ไม่ได้ (500 เพื่อให้ LINE ส่งซ้ำ — มี event_id กันซ้ำ)
 *
 * รันบน Node runtime: LINE ตอบ "Invalid proxied address" เมื่อเรียก Bearer API (reply / profile)
 * จาก Edge ทำให้ตอบลูกค้าไม่ได้ (ดู ADM-034 และ api/line-tools.ts)
 */
export const config = { runtime: 'nodejs', api: { bodyParser: false } };

import type { IncomingMessage, ServerResponse } from 'node:http';
import { env } from './_lib/env.js';
import { supabaseRpc } from './_lib/supabaseAdmin.js';
import {
  buildQuickReplyLabels,
  eventUserId,
  nonTextLabel,
  parseWebhookBody,
  planTextReply,
  textMessageWithQuickReply,
  verifyLineSignature,
  type LineWebhookEvent,
  type ReplyConfig,
} from './_lib/line.js';

const MAX_EVENTS = 25;

/** ผลการตัดสินของเมนูแบบมีขั้นตอน (ดู public.line_flow_step) */
interface FlowStep {
  action: 'none' | 'reply' | 'human';
  node?: string;
  reply?: string;
  options?: string[];
}

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });
}

async function replyMessage(token: string, replyToken: string | undefined, message: Record<string, unknown>): Promise<void> {
  if (!token || !replyToken) return;
  try {
    const res = await fetch('https://api.line.me/v2/bot/message/reply', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ replyToken, messages: [message] }),
    });
    if (!res.ok) console.error('[line-webhook] reply failed', res.status);
  } catch (e) {
    console.error('[line-webhook] reply error', e instanceof Error ? e.message : 'unknown');
  }
}

async function replyText(token: string, replyToken: string | undefined, text: string): Promise<void> {
  if (!text) return;
  await replyMessage(token, replyToken, { type: 'text', text: text.slice(0, 4900) });
}

/** ตัดสินเมนูแบบมีขั้นตอน — ล้มเหลว (เช่นยังไม่ apply migration) ให้ทำงานแบบเดิมต่อ */
async function flowStep(userId: string, text: string): Promise<FlowStep> {
  try {
    const r = await supabaseRpc('line_flow_step', { p_line_user_id: userId, p_text: text }, { service: true });
    if (r.error || !r.data) return { action: 'none' };
    return r.data as FlowStep;
  } catch (e) {
    console.error('[line-webhook] flow_step failed', e instanceof Error ? e.message : 'unknown');
    return { action: 'none' };
  }
}

async function fetchProfile(token: string, userId: string): Promise<{ name: string; picture: string }> {
  if (!token) return { name: '', picture: '' };
  try {
    const res = await fetch(`https://api.line.me/v2/bot/profile/${encodeURIComponent(userId)}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) return { name: '', picture: '' };
    const p = (await res.json()) as { displayName?: string; pictureUrl?: string };
    return { name: String(p.displayName ?? ''), picture: String(p.pictureUrl ?? '') };
  } catch {
    return { name: '', picture: '' };
  }
}

function must<T>(r: { data: unknown; error: string | null }, what: string): T {
  if (r.error) throw new Error(`${what}: ${r.error}`);
  return r.data as T;
}

async function upsertContact(
  userId: string,
  name: string | null,
  picture: string | null,
  followed: boolean,
): Promise<{ is_new: boolean }> {
  const r = await supabaseRpc(
    'line_upsert_contact',
    { p_line_user_id: userId, p_display_name: name, p_picture_url: picture, p_followed: followed },
    { service: true },
  );
  return must<{ is_new: boolean }>(r, 'upsert_contact');
}

async function handleEvent(
  e: LineWebhookEvent,
  cfg: ReplyConfig,
  token: string,
): Promise<void> {
  const userId = eventUserId(e);
  if (!userId || e.mode === 'standby') return;

  if (e.type === 'unfollow') {
    await upsertContact(userId, null, null, false);
    return;
  }

  if (e.type === 'follow') {
    const p = await fetchProfile(token, userId);
    await upsertContact(userId, p.name, p.picture, true);
    await replyText(token, e.replyToken, cfg.welcome_message);
    return;
  }

  if (e.type !== 'message' || !e.message) return;

  const c = await upsertContact(userId, null, null, true);
  if (c.is_new) {
    const p = await fetchProfile(token, userId);
    if (p.name || p.picture) await upsertContact(userId, p.name, p.picture, true);
  }

  const isText = e.message.type === 'text';
  const text = isText ? String(e.message.text ?? '') : '';
  const plan = isText ? planTextReply(text, cfg) : ({ kind: 'support' } as const);

  // เมนูแบบมีขั้นตอน: ตอบตามโหนดพร้อมปุ่ม (ไม่เก็บเข้ากล่อง) · "คุยกับแอดมิน" ไปต่อด้านล่าง
  if (isText && cfg.guided_enabled) {
    let step = await flowStep(userId, text);
    // ปุ่มเมนู "สอบถาม" เมื่อเปิดเมนูแบบมีขั้นตอน = กลับไปเมนูหลัก
    if (step.action === 'none' && plan.kind === 'menu') step = await flowStep(userId, 'เมนูหลัก');

    if (step.action === 'reply') {
      const labels = buildQuickReplyLabels(step.options ?? [], step.node === 'root');
      await replyMessage(token, e.replyToken, textMessageWithQuickReply(step.reply ?? '', labels));
      return;
    }
    if (step.action === 'human') {
      // ผู้ใช้ขอคุยกับคนเอง → เข้ากล่องเสมอ และตอบรับเสมอ (ไม่นับโควตาตอบรับ 30 นาที)
      const r = must<{ stored?: boolean }>(
        await supabaseRpc(
          'line_insert_message',
          {
            p_line_user_id: userId,
            p_event_id: e.webhookEventId ?? '',
            p_kind: 'text',
            p_body: text,
            p_auto_replied: false,
          },
          { service: true },
        ),
        'insert_message',
      );
      if (r.stored) await replyText(token, e.replyToken, cfg.ack_message);
      return;
    }
  }

  // ปุ่มเมนู "สอบถาม" — เป็นการกดปุ่ม ไม่เก็บเข้ากล่อง
  if (plan.kind === 'menu') {
    await replyText(token, e.replyToken, plan.reply);
    return;
  }

  const stored = must<{ stored?: boolean; should_ack?: boolean }>(
    await supabaseRpc(
      'line_insert_message',
      {
        p_line_user_id: userId,
        p_event_id: e.webhookEventId ?? '',
        p_kind: e.message.type ?? 'text',
        p_body: isText ? text : nonTextLabel(e.message.type ?? ''),
        p_auto_replied: plan.kind === 'keyword',
      },
      { service: true },
    ),
    'insert_message',
  );

  if (plan.kind === 'keyword') {
    // ส่งซ้ำจาก LINE (stored=false) ก็ไม่ตอบซ้ำ
    if (stored.stored) await replyText(token, e.replyToken, plan.reply);
    return;
  }
  if (stored.should_ack) await replyText(token, e.replyToken, cfg.ack_message);
}

async function webHandler(req: Request): Promise<Response> {
  if (req.method !== 'POST') return json(405, { error: 'METHOD_NOT_ALLOWED' });

  const secret = env('LINE_CHANNEL_SECRET');
  if (!secret) return json(503, { error: 'LINE_NOT_CONFIGURED' });

  const raw = await req.text();
  if (!(await verifyLineSignature(secret, raw, req.headers.get('x-line-signature')))) {
    return json(401, { error: 'BAD_SIGNATURE' });
  }

  const events = parseWebhookBody(raw);
  if (!events) return json(400, { error: 'BAD_BODY' });
  if (events.length === 0) return json(200, { ok: true });

  let cfg: (ReplyConfig & { webhook_enabled?: boolean }) | null = null;
  try {
    cfg = must<ReplyConfig & { webhook_enabled?: boolean }>(
      await supabaseRpc('line_get_config', {}, { service: true }),
      'get_config',
    );
  } catch (e) {
    console.error('[line-webhook] config failed', e instanceof Error ? e.message : 'unknown');
    return json(500, { error: 'CONFIG_FAILED' });
  }
  if (!cfg?.webhook_enabled) return json(200, { ok: true, enabled: false });

  const token = env('LINE_CHANNEL_ACCESS_TOKEN') || '';
  let failed = 0;
  for (const e of events.slice(0, MAX_EVENTS)) {
    try {
      await handleEvent(e, cfg, token);
    } catch (err) {
      failed++;
      console.error('[line-webhook] event failed', e.type, err instanceof Error ? err.message : 'unknown');
    }
  }
  return failed > 0 ? json(500, { error: 'PARTIAL_FAILURE' }) : json(200, { ok: true });
}

// ── Node runtime adapter ────────────────────────────────────────────────────
// ลายเซ็นต้องคำนวณจาก body ดิบ (bytes) — ถ้าอ่านได้จาก stream ใช้ตามนั้น
// ถ้า Vercel parse JSON ให้แล้ว (req.body) จะ serialize ใหม่ ซึ่งมักตรงกับต้นฉบับของ LINE (JSON กระชับ)
async function readRawBody(req: IncomingMessage & { body?: unknown }): Promise<BodyInit | undefined> {
  if (req.method === 'GET' || req.method === 'HEAD') return undefined;
  const pre = req.body;
  if (typeof pre === 'string') return pre;
  if (pre instanceof Uint8Array) return pre as unknown as BodyInit;
  if (pre !== undefined && pre !== null) return JSON.stringify(pre);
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
  const body = await readRawBody(req);
  if (body !== undefined) init.body = body;
  const url = `https://${req.headers.host || 'localhost'}${req.url || '/'}`;
  const webRes = await webHandler(new Request(url, init));
  res.statusCode = webRes.status;
  webRes.headers.forEach((v, k) => res.setHeader(k, v));
  res.end(Buffer.from(await webRes.arrayBuffer()));
}
