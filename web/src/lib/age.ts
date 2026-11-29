/** Age / adult helpers — calendar day in Asia/Bangkok */

const BANGKOK = 'Asia/Bangkok';

export function bangkokYmd(d = new Date()): { y: number; m: number; day: number } {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: BANGKOK,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(d);
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? 0);
  return { y: get('year'), m: get('month'), day: get('day') };
}

export function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/** Parse YYYY-MM-DD; return null if invalid calendar date */
export function parseBirthDate(iso: string): { y: number; m: number; day: number } | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso.trim());
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (mo < 1 || mo > 12 || d < 1 || d > daysInMonth(y, mo)) return null;
  return { y, m: mo, day: d };
}

export function ageFromBirthDate(iso: string, today = new Date()): number | null {
  const birth = parseBirthDate(iso);
  if (!birth) return null;
  const now = bangkokYmd(today);
  let age = now.y - birth.y;
  if (now.m < birth.m || (now.m === birth.m && now.day < birth.day)) age -= 1;
  return age;
}

export function isAdultFromBirthDate(iso: string, today = new Date()): boolean {
  const age = ageFromBirthDate(iso, today);
  return age != null && age >= 18;
}

/** Valid signup DOB: not future, age 1–120 */
export function validateSignupBirthDate(iso: string, today = new Date()): string | null {
  const birth = parseBirthDate(iso);
  if (!birth) return 'กรอกวัน เดือน ปีเกิดให้ครบและถูกต้อง';
  const age = ageFromBirthDate(iso, today);
  if (age == null) return 'กรอกวัน เดือน ปีเกิดให้ครบและถูกต้อง';
  if (age < 1) return 'วันเกิดต้องไม่ใช่วันในอนาคต';
  if (age > 120) return 'วันเกิดไม่ถูกต้อง';
  return null;
}

export function toBirthIso(y: number, m: number, day: number): string {
  return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}
