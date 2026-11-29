import type { SessionUser } from './types';

/** URL handle สั้นแบบ ASCII — ชื่อไทยโชว์ในหน้าโปรไฟล์ ไม่ยัดลง path */
export function slugifyProfileName(name: string): string {
  const ascii = name
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '-')
    .replace(/[^a-z0-9._-]/g, '')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
  return ascii;
}

/**
 * สร้าง slug โปรไฟล์สั้น ๆ
 * - ใช้อีเมลส่วนหน้าถ้าเป็นอังกฤษ/ตัวเลข
 * - ไม่ใส่ชื่อไทยใน URL (บราวเซอร์จะกลายเป็น %xx ยาวมาก)
 * - fallback เป็นรหัสสั้นจาก user id
 */
export function profileSlugFor(user: Pick<SessionUser, 'id' | 'email' | 'display_name'>): string {
  const fromEmail = slugifyProfileName(user.email.split('@')[0] ?? '');
  if (fromEmail.length >= 3) return fromEmail.slice(0, 24);
  const fromName = slugifyProfileName(user.display_name);
  if (fromName.length >= 3) return fromName.slice(0, 24);
  return user.id.replace(/-/g, '').slice(0, 10);
}

export function profilePathFor(user: Pick<SessionUser, 'id' | 'email' | 'display_name'>): string {
  // ไม่ encodeURIComponent — slug เป็น ASCII อยู่แล้ว
  return `/u/${profileSlugFor(user)}`;
}

export function decodeProfileSlug(param: string): string {
  try {
    return decodeURIComponent(param);
  } catch {
    return param;
  }
}

export function slugsMatch(a: string, b: string): boolean {
  return a.normalize('NFC') === b.normalize('NFC')
    || a.toLowerCase() === b.toLowerCase();
}
