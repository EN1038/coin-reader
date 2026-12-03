import type { AgeRating } from './types';

/** ตัวเลือกเรทอายุ — ข้อความเต็มแบบแพลตฟอร์มอ่านคอมิก */
export const AGE_RATING_OPTIONS: { value: AgeRating; label: string }[] = [
  { value: 'all', label: 'เหมาะสำหรับผู้ชมทุกวัย' },
  { value: '7', label: 'ผู้ปกครองควรแนะนำ (7+)' },
  { value: '13', label: 'ผู้ปกครองควรแนะนำ (13+)' },
  { value: '17', label: 'เหมาะสำหรับผู้มีอายุ 17+' },
  { value: '18', label: 'เหมาะสำหรับผู้มีอายุ 18+' },
];

export function normalizeAgeRating(raw: string | null | undefined): AgeRating {
  if (raw === '15') return '17'; // legacy
  if (raw === '7' || raw === '13' || raw === '17' || raw === '18') return raw;
  return 'all';
}

export function ageRatingLabel(r: AgeRating | string): string {
  const n = normalizeAgeRating(r);
  const hit = AGE_RATING_OPTIONS.find((o) => o.value === n);
  if (hit) return hit.label;
  return 'เหมาะสำหรับผู้ชมทุกวัย';
}

/** ป้ายสั้นบนปก (ทุกวัย / 7+ / 13+ / 17+ / 18+) */
export function ageRatingShort(r: AgeRating | string | null | undefined): string {
  const n = normalizeAgeRating(r ?? 'all');
  if (n === 'all') return 'ทุกวัย';
  return `${n}+`;
}

/** true เมื่อเป็นเรทจำกัดอายุ (ไม่ใช่ทุกวัย) */
export function ageRatingIsRestricted(r: AgeRating | string | null | undefined): boolean {
  return normalizeAgeRating(r ?? 'all') !== 'all';
}

/** ดึงเรทจาก Work (age_rating หรือ rating แบบเก่า) */
export function workAgeRating(work: {
  age_rating?: AgeRating | string | null;
  rating?: string | null;
}): AgeRating {
  if (work.age_rating) return normalizeAgeRating(work.age_rating);
  const rating = String(work.rating ?? '');
  if (rating === '18+' || rating.includes('18+')) return '18';
  const m = rating.match(/\b(7|13|15|17|18)\+/);
  if (m) return normalizeAgeRating(m[1]);
  return 'all';
}
