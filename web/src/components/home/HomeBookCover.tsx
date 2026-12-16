import type { ReactNode } from 'react';
import type { Work } from '../../lib/types';
import { Cover } from '../CoverCard';
import { IconStar } from '../icons';
import { AgeRatingBadge } from '../AgeRatingBadge';

/** Homepage / rails cover — same rounded card frame as global `Cover`. */
export function HomeBookCover({
  title,
  coverUrl,
  badge,
  work,
  className = '',
}: {
  title: string;
  coverUrl?: string | null;
  badge?: ReactNode;
  /** เมื่อส่งมา จะแปะป้ายเรทอายุบนปกอัตโนมัติ */
  work?: Pick<Work, 'age_rating' | 'rating'>;
  className?: string;
}) {
  const age = work ? <AgeRatingBadge work={work} /> : null;
  const tag = badge || age ? (
    <>
      {age ? <span className="cover-badges">{age}</span> : null}
      {badge}
    </>
  ) : undefined;

  return (
    <Cover
      work={{ title, cover_url: coverUrl ?? null }}
      tag={tag}
      className={className}
    />
  );
}

export function StarScore({ score, count }: { score: number; count?: number }) {
  const full = Math.max(0, Math.min(5, Math.round(score)));
  return (
    <span className="stars" aria-label={`คะแนน ${score.toFixed(1)}`}>
      {Array.from({ length: 5 }).map((_, i) => (
        <IconStar key={i} size={12} className={i < full ? undefined : 'off'} />
      ))}
      <span className="stars-score">
        {score.toFixed(1)}
        {typeof count === 'number' ? ` · ${count}` : ''}
      </span>
    </span>
  );
}

export function OriginTag({ origin }: { origin?: 'original' | 'translation' | null }) {
  if (origin === 'translation') {
    return <span className="tag tag-manga">Fan-Comic</span>;
  }
  return <span className="tag tag-canvas">Original</span>;
}
