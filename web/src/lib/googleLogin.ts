/**
 * จำ "next" ก่อน redirect ไป Google — เก็บใน sessionStorage แทน query string
 * เพราะ redirectTo ของ Supabase ต้องตรงกับ allowlist (ห้ามมี query ที่ไม่ได้ลงทะเบียน)
 */
const GOOGLE_NEXT_KEY = 'sc_google_next';

/** รับเฉพาะเส้นทางภายในเว็บ (กัน open redirect) */
export function safeGoogleNext(next: string | undefined | null): string {
  if (!next || !next.startsWith('/') || next.startsWith('//')) return '/';
  return next;
}

export function saveGoogleNext(next: string): void {
  try {
    sessionStorage.setItem(GOOGLE_NEXT_KEY, safeGoogleNext(next));
  } catch {
    // private mode / storage ถูกปิด — ใช้ '/' ตอนกลับมา
  }
}

export function takeGoogleNext(): string {
  try {
    const v = sessionStorage.getItem(GOOGLE_NEXT_KEY);
    sessionStorage.removeItem(GOOGLE_NEXT_KEY);
    return safeGoogleNext(v);
  } catch {
    return '/';
  }
}
