/**
 * ตรวจลายเซ็น Standard Webhooks (ที่ Supabase Send Email Hook ใช้)
 * ไม่ import อะไรเพิ่ม เพื่อให้เทสต์รันด้วย node --experimental-strip-types ได้
 */

const TOLERANCE_SEC = 300;

function base64ToBytes(b64: string): Uint8Array<ArrayBuffer> {
  const bin = atob(b64);
  const out = new Uint8Array(new ArrayBuffer(bin.length));
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function bytesToBase64(buf: ArrayBuffer): string {
  const arr = new Uint8Array(buf);
  let s = '';
  for (let i = 0; i < arr.length; i++) s += String.fromCharCode(arr[i]!);
  return btoa(s);
}

/** รับ secret รูปแบบ `v1,whsec_<base64>` หรือ `whsec_<base64>` */
export function parseHookSecret(secret: string): Uint8Array<ArrayBuffer> {
  const raw = secret.trim().replace(/^v1,/, '').replace(/^whsec_/, '');
  return base64ToBytes(raw);
}

function timingSafeEqualStr(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export async function verifyStandardWebhook(input: {
  secret: string;
  id: string | null;
  timestamp: string | null;
  signature: string | null;
  body: string;
  nowSec?: number;
}): Promise<boolean> {
  const { id, timestamp, signature, body } = input;
  if (!id || !timestamp || !signature) return false;

  const ts = Number(timestamp);
  if (!Number.isFinite(ts)) return false;
  const now = input.nowSec ?? Math.floor(Date.now() / 1000);
  if (Math.abs(now - ts) > TOLERANCE_SEC) return false;

  const key = await crypto.subtle.importKey(
    'raw',
    parseHookSecret(input.secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const mac = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${id}.${timestamp}.${body}`));
  const expected = bytesToBase64(mac);

  // header อาจมีหลายค่าคั่นด้วยช่องว่าง เช่น "v1,abc v1,def"
  return signature.split(' ').some((part) => {
    const [version, value] = part.split(',');
    return version === 'v1' && value !== undefined && timingSafeEqualStr(value, expected);
  });
}
