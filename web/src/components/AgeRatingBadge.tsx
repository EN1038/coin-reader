import type { Work } from '../lib/types';
import { ageRatingIsRestricted, ageRatingShort, workAgeRating } from '../lib/ageRating';

/** ป้ายเรทอายุ — โชว์เฉพาะเรทจำกัด (ผู้ปกครองควรแนะนำ / 18+) ไม่โชว์ทุกวัย */
export function AgeRatingBadge({
  work,
  className = '',
}: {
  work: Pick<Work, 'age_rating' | 'rating'>;
  className?: string;
}) {
  const age = workAgeRating(work);
  if (!ageRatingIsRestricted(age)) return null;
  const label = ageRatingShort(age);
  const tone = age === '18' ? 'age' : 'age age-soft';
  return (
    <span className={`mini-badge ${tone}${className ? ` ${className}` : ''}`}>
      {label}
    </span>
  );
}
