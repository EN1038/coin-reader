// ส่วนที่เป็นตรรกะล้วนของ LINE (ไม่ import ข้ามไฟล์ เพื่อให้เทสต์รันด้วย node --experimental-strip-types ได้)
// ใช้ Web Crypto เท่านั้น → ทำงานได้ทั้ง edge runtime และ node

const enc = new TextEncoder();
const dec = new TextDecoder();

// ── base64 ───────────────────────────────────────────────────────────────────
function bytesToB64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]!);
  return btoa(s);
}

function b64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function toB64Url(bytes: Uint8Array): string {
  return bytesToB64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromB64Url(s: string): Uint8Array {
  const pad = s.length % 4 === 0 ? '' : '='.repeat(4 - (s.length % 4));
  return b64ToBytes(s.replace(/-/g, '+').replace(/_/g, '/') + pad);
}

async function hmacSha256(secret: string, data: string): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  return new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(data)));
}

function timingSafeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i]! ^ b[i]!;
  return diff === 0;
}

export async function sha256Hex(data: string): Promise<string> {
  const buf = new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(data)));
  return Array.from(buf, (b) => b.toString(16).padStart(2, '0')).join('');
}

// ── Webhook: X-Line-Signature = base64(HMAC-SHA256(channelSecret, rawBody)) ──
export async function verifyLineSignature(
  channelSecret: string,
  rawBody: string,
  signature: string | null | undefined,
): Promise<boolean> {
  if (!channelSecret || !signature) return false;
  let given: Uint8Array;
  try {
    given = b64ToBytes(signature.trim());
  } catch {
    return false;
  }
  const expected = await hmacSha256(channelSecret, rawBody);
  return timingSafeEqual(expected, given);
}

// ── state ของ LINE Login (ลงนามด้วย HMAC ไม่ต้องใช้ cookie/DB) ────────────────
export interface LineState {
  /** login = เข้าสู่ระบบ/สมัคร · link = ผูกกับบัญชีที่ล็อกอินอยู่ */
  m: 'login' | 'link';
  /** nonce ของ OIDC (ตรวจกับ id_token) */
  n: string;
  /** รหัสผูกกับเบราว์เซอร์ (เก็บใน sessionStorage ฝั่งเว็บ กัน login CSRF) */
  c: string;
  /** เส้นทางที่จะไปต่อหลังล็อกอิน */
  x: string;
  /** user id (เฉพาะ mode link) */
  u?: string;
  /** หมดอายุ (epoch ms) */
  e: number;
}

export async function signLineState(state: LineState, secret: string): Promise<string> {
  const body = toB64Url(enc.encode(JSON.stringify(state)));
  const sig = toB64Url(await hmacSha256(secret, body));
  return `${body}.${sig}`;
}

export async function verifyLineState(
  token: string,
  secret: string,
  nowMs: number = Date.now(),
): Promise<LineState | null> {
  if (!secret || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [body, sig] = parts as [string, string];
  let given: Uint8Array;
  try {
    given = fromB64Url(sig);
  } catch {
    return null;
  }
  const expected = await hmacSha256(secret, body);
  if (!timingSafeEqual(expected, given)) return null;
  try {
    const s = JSON.parse(dec.decode(fromB64Url(body))) as LineState;
    if (s.m !== 'login' && s.m !== 'link') return null;
    if (typeof s.n !== 'string' || typeof s.c !== 'string' || typeof s.x !== 'string') return null;
    if (typeof s.e !== 'number' || s.e < nowMs) return null;
    if (s.m === 'link' && typeof s.u !== 'string') return null;
    return s;
  } catch {
    return null;
  }
}

/** เส้นทางภายในเว็บเท่านั้น (กัน open redirect) */
export function safeNextPath(raw: unknown, fallback = '/'): string {
  if (typeof raw !== 'string') return fallback;
  const v = raw.trim();
  if (!v.startsWith('/') || v.startsWith('//') || v.includes('\\') || v.length > 300) return fallback;
  if (/[\r\n]/.test(v)) return fallback;
  return v;
}

export function randomToken(bytes = 16): string {
  const buf = new Uint8Array(bytes);
  crypto.getRandomValues(buf);
  return toB64Url(buf);
}

export function buildAuthorizeUrl(input: {
  channelId: string;
  redirectUri: string;
  state: string;
  nonce: string;
}): string {
  const q = new URLSearchParams({
    response_type: 'code',
    client_id: input.channelId,
    redirect_uri: input.redirectUri,
    state: input.state,
    scope: 'profile openid',
    nonce: input.nonce,
  });
  return `https://access.line.me/oauth2/v2.1/authorize?${q.toString()}`;
}

/** อีเมลสำรองของบัญชีที่สมัครด้วย LINE — ต้องตรงกับ public.is_placeholder_email ในฐานข้อมูล */
export const PLACEHOLDER_EMAIL_DOMAIN = 'line.invalid';

export function placeholderEmailFor(lineUserId: string): string {
  const local = /^[A-Za-z0-9]{5,64}$/.test(lineUserId) ? lineUserId.toLowerCase() : null;
  if (!local) throw new Error('BAD_LINE_USER_ID');
  return `line_${local}@${PLACEHOLDER_EMAIL_DOMAIN}`;
}

export function isPlaceholderEmail(email: string | null | undefined): boolean {
  return (email ?? '').toLowerCase().endsWith(`@${PLACEHOLDER_EMAIL_DOMAIN}`);
}

// ── ตั้งค่า / เมนู / ตอบอัตโนมัติ ─────────────────────────────────────────────
export interface MenuButton {
  label: string;
  type: 'uri' | 'message';
  value: string;
  color: string;
}

export interface AutoReplyRule {
  keywords: string[];
  reply: string;
}

export interface ReplyConfig {
  welcome_message: string;
  ack_message: string;
  inquiry_prompt: string;
  auto_replies: AutoReplyRule[];
  menu: MenuButton[];
  guided_enabled?: boolean;
}

/** ปุ่มกลางที่ Quick Reply ทุกเมนูมี (ตรงกับ public.line_flow_reserved) */
export const FLOW_BACK_LABEL = 'เมนูหลัก';
export const FLOW_HUMAN_LABEL = 'คุยกับแอดมิน';

/** ปุ่ม Quick Reply ของเมนูหนึ่ง: ตัวเลือกของโหนด (≤10) + ปุ่มกลับเมนูหลัก (ถ้าไม่ใช่เมนูหลัก) + คุยกับแอดมิน ≤ 13 (ขีดจำกัดของ LINE) */
export function buildQuickReplyLabels(options: string[], isRoot: boolean): string[] {
  const labels = options.filter(Boolean).slice(0, 10);
  if (!isRoot) labels.push(FLOW_BACK_LABEL);
  labels.push(FLOW_HUMAN_LABEL);
  return labels.slice(0, 13);
}

/** ข้อความตัวอักษรพร้อมปุ่ม Quick Reply (ผู้ใช้แตะปุ่ม = ส่งข้อความเท่ากับ label) */
export function textMessageWithQuickReply(text: string, labels: string[]): Record<string, unknown> {
  const msg: Record<string, unknown> = { type: 'text', text: text.slice(0, 4900) };
  if (labels.length) {
    msg.quickReply = {
      items: labels.slice(0, 13).map((label) => ({
        type: 'action',
        action: { type: 'message', label: label.slice(0, 20), text: label },
      })),
    };
  }
  return msg;
}

export function normalizeText(s: string): string {
  return s.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();
}

export type TextPlan =
  | { kind: 'menu'; reply: string }
  | { kind: 'keyword'; reply: string }
  | { kind: 'support' };

/**
 * ตัดสินว่าจะทำอย่างไรกับข้อความตัวอักษร
 * - ตรงกับปุ่มเมนูแบบ message → ตอบคำแนะนำ ไม่เก็บเข้ากล่อง (เป็นการกดปุ่ม ไม่ใช่ข้อความจริง)
 * - ตรงคีย์เวิร์ด → ตอบตามที่ตั้ง และเก็บเป็น "จัดการแล้ว"
 * - อื่น ๆ → เข้ากล่องข้อความให้แอดมิน
 */
export function planTextReply(text: string, cfg: ReplyConfig): TextPlan {
  const t = normalizeText(text);
  if (!t) return { kind: 'support' };

  for (const b of cfg.menu ?? []) {
    if (b.type === 'message' && normalizeText(b.value) === t) {
      return { kind: 'menu', reply: cfg.inquiry_prompt };
    }
  }
  for (const rule of cfg.auto_replies ?? []) {
    for (const kw of rule.keywords ?? []) {
      const k = normalizeText(String(kw));
      if (k && t.includes(k)) return { kind: 'keyword', reply: rule.reply };
    }
  }
  return { kind: 'support' };
}

const KIND_LABEL: Record<string, string> = {
  image: '[รูปภาพ]',
  video: '[วิดีโอ]',
  audio: '[ข้อความเสียง]',
  file: '[ไฟล์]',
  location: '[ตำแหน่งที่ตั้ง]',
  sticker: '[สติกเกอร์]',
};

export function nonTextLabel(type: string): string {
  return KIND_LABEL[type] ?? `[${type || 'ข้อความ'}]`;
}

export function resolveMenuUrl(value: string, appUrl: string): string {
  const base = appUrl.replace(/\/+$/, '');
  const absolute = /^https:\/\//i.test(value) ? value : `${base}${value.startsWith('/') ? value : `/${value}`}`;
  // เข้ารหัสอักษรที่ไม่ใช่ ASCII (เช่น ภาษาไทย) และช่องว่าง — LINE รับเฉพาะ URL ที่เข้ารหัสแล้ว
  // URL ผิดรูปแบบจะ throw → เรียกจาก adminSyncMenu แล้วตอบ 400 INVALID_LINE_SETTINGS
  return new URL(absolute).toString();
}

/** Rich menu แถวเดียว 2500x843 แบ่งเท่า ๆ กันตามจำนวนปุ่ม (2–4) */
export function buildRichMenuPayload(
  buttons: MenuButton[],
  chatBarText: string,
  appUrl: string,
): Record<string, unknown> {
  if (buttons.length < 2 || buttons.length > 4) throw new Error('MENU_BUTTON_COUNT');
  const width = 2500;
  const height = 843;
  const w = Math.floor(width / buttons.length);
  return {
    size: { width, height },
    selected: true,
    name: `stockcomic-${buttons.length}btn`,
    chatBarText: chatBarText.slice(0, 14),
    areas: buttons.map((b, i) => ({
      bounds: {
        x: i * w,
        y: 0,
        width: i === buttons.length - 1 ? width - w * i : w,
        height,
      },
      action:
        b.type === 'uri'
          ? { type: 'uri', label: b.label.slice(0, 20), uri: resolveMenuUrl(b.value, appUrl) }
          : { type: 'message', label: b.label.slice(0, 20), text: b.value.slice(0, 300) },
    })),
  };
}

// ── webhook events ───────────────────────────────────────────────────────────
export interface LineWebhookEvent {
  type?: string;
  webhookEventId?: string;
  replyToken?: string;
  mode?: string;
  source?: { type?: string; userId?: string };
  message?: { type?: string; id?: string; text?: string };
  deliveryContext?: { isRedelivery?: boolean };
}

export function parseWebhookBody(raw: string): LineWebhookEvent[] | null {
  try {
    const j = JSON.parse(raw) as { events?: unknown };
    if (!j || !Array.isArray(j.events)) return null;
    return j.events.filter((e): e is LineWebhookEvent => !!e && typeof e === 'object');
  } catch {
    return null;
  }
}

/** ใช้ได้เฉพาะแชทตัวต่อตัว (ไม่รับกลุ่ม/ห้อง) และ userId รูปแบบที่ถูกต้อง */
export function eventUserId(e: LineWebhookEvent): string | null {
  if (e.source?.type !== 'user') return null;
  const id = e.source.userId ?? '';
  return /^[A-Za-z0-9]{5,64}$/.test(id) ? id : null;
}
