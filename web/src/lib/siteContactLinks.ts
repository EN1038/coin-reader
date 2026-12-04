// ช่องทางติดต่อท้ายเว็บ: ข้อมูลช่องทาง + ตรวจ URL (ไม่ import React/Supabase เพื่อให้เทสต์ด้วย node ได้)
import type { ErrorCode } from './errors/codes';
import type { SiteContactKey, SiteContactLink } from './types';

export const SITE_CONTACT_KEYS: readonly SiteContactKey[] = ['facebook', 'line', 'x'];

export const SITE_CONTACT_META: ReadonlyArray<{
  key: SiteContactKey;
  label: string;
  placeholder: string;
}> = [
  { key: 'facebook', label: 'Facebook', placeholder: 'https://www.facebook.com/ชื่อเพจ' },
  { key: 'line', label: 'LINE', placeholder: 'https://line.me/R/ti/p/@ไอดีบัญชี' },
  { key: 'x', label: 'X', placeholder: 'https://x.com/ชื่อบัญชี' },
];

export type SiteContactValues = Record<SiteContactKey, string>;

export function emptyContactValues(): SiteContactValues {
  return { facebook: '', line: '', x: '' };
}

/** แปลงผลจากเซิร์ฟเวอร์เป็นค่าครบทั้ง 3 ช่อง (ช่องที่ไม่มี/ไม่ใช่ข้อความ = ว่าง) */
export function contactValuesFrom(links: ReadonlyArray<Pick<SiteContactLink, 'key' | 'url'>> | null | undefined): SiteContactValues {
  const out = emptyContactValues();
  for (const l of links ?? []) {
    if (SITE_CONTACT_KEYS.includes(l.key) && typeof l.url === 'string') out[l.key] = l.url.trim();
  }
  return out;
}

/** ว่าง = ผ่าน (ไม่แสดงโลโก้) · ไม่ว่างต้องเป็น http(s) ที่มีโฮสต์ ไม่มีช่องว่าง ยาวไม่เกิน 500 */
export function validateContactUrl(raw: string): ErrorCode | null {
  const url = raw.trim();
  if (!url) return null;
  if (url.length > 500 || /\s/.test(url)) return 'VAL-016';
  try {
    const u = new URL(url);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return 'VAL-016';
    if (!u.hostname) return 'VAL-016';
  } catch {
    return 'VAL-016';
  }
  return null;
}

/** ช่องทางที่ตั้งค่าแล้วและ URL ใช้ได้ — เรียงตามลำดับมาตรฐาน (ใช้แสดงท้ายเว็บ) */
export function activeContactLinks(values: SiteContactValues): SiteContactLink[] {
  return SITE_CONTACT_KEYS
    .map((key) => ({ key, url: values[key].trim() }))
    .filter((l) => l.url !== '' && validateContactUrl(l.url) === null);
}
