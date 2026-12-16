import { Link } from 'react-router-dom';
import type { Work } from '../lib/types';
import { Cover } from './CoverCard';
import { AgeRatingBadge } from './AgeRatingBadge';
import { CategoryPills } from './CategoryPills';
import { formatCount, kindLabel, relativeTime } from '../lib/format';
import { IconEye, IconHeart, IconShelf, IconStar } from './icons';
import { UserAvatar } from './UserAvatar';
import { StarScore } from './home/HomeBookCover';

export { AgeRatingBadge } from './AgeRatingBadge';

export function CoverBadges({ work }: { work: Work }) {
  return (
    <span className="cover-badges">
      {work.origin === 'original' && <span className="mini-badge canvas">Original</span>}
      {work.status === 'completed' && <span className="mini-badge done">จบ</span>}
      {work.is_new && <span className="mini-badge fresh">ใหม่</span>}
      <AgeRatingBadge work={work} />
    </span>
  );
}

/**
 * Shared work poster card — home / discover / library / author / related.
 * Layout: cover → title → category → author → stars → stats icons
 */
export function SeriesCard({ work, showNew }: { work: Work; showNew?: boolean }) {
  const badgeWork = showNew ? { ...work, is_new: true } : work;
  return (
    <Link to={`/works/${work.slug}`} className="cm-poster">
      <div className="cm-poster-cover">
        <Cover work={work} tag={<CoverBadges work={badgeWork} />} />
      </div>
      <div className="cm-poster-body">
        <div className="cm-poster-title">{work.title}</div>
        <CategoryPills category={work.category} rating={work.rating} />
        <div className="cm-poster-author muted">{work.author_name || '—'}</div>
        <StarScore score={work.score} />
        <div className="cm-poster-meta">
          <span className="meta-inline" title="วิว"><IconEye size={15} /> {formatCount(work.views)}</span>
          <span className="meta-inline" title="บุ๊คมาร์ก"><IconShelf size={15} /> {formatCount(work.bookmark_count ?? 0)}</span>
          <span className="meta-inline" title="ไลค์"><IconHeart size={15} /> {formatCount(work.rating_count)}</span>
        </div>
      </div>
    </Link>
  );
}

/** Alias used by home / detail — same as SeriesCard */
export const MangaPosterCard = SeriesCard;

/** Horizontal home rail card — richer meta in a single scroll row */
export function RailSeriesCard({ work }: { work: Work }) {
  return (
    <Link to={`/works/${work.slug}`} className="cm-poster cm-rail-card">
      <div className="cm-poster-cover">
        <Cover work={work} tag={<CoverBadges work={work} />} />
      </div>
      <div className="cm-poster-body">
        <div className="cm-poster-title">{work.title}</div>
        <div className="cm-rail-author">
          <UserAvatar name={work.author_name} src={work.author_avatar_url} size={18} />
          <span>{work.author_name}</span>
        </div>
        <div className="cm-poster-meta cm-rail-stats">
          <span className="meta-inline" title="วิว"><IconEye size={12} /> {formatCount(work.views)}</span>
          <span className="meta-inline" title="คะแนน"><IconStar size={12} className="ic-star" /> {work.score.toFixed(1)}</span>
        </div>
        <div className="cm-rail-foot">
          <span>ตอนที่ {work.chapter_count}</span>
          <span>{relativeTime(work.latest_at)}</span>
        </div>
      </div>
    </Link>
  );
}

export function UpdateCard({
  work,
  episodes,
}: {
  work: Work;
  episodes: { id: string; number: number; title: string; published_at: string }[];
}) {
  const stars = Math.max(0, Math.min(5, Math.round(work.score)));
  return (
    <Link to={`/works/${work.slug}`} className="update-card">
      <div className="update-cover">
        <Cover work={work} tag={<CoverBadges work={work} />} />
      </div>
      <div className="update-body">
        <div className="update-title">{work.title}</div>
        <div className="update-by">
          <UserAvatar name={work.author_name} src={work.author_avatar_url} size={18} />
          <span>{work.author_name}</span>
          <span className="muted">· {kindLabel(work.kind)}</span>
        </div>
        <div className="update-stats">
          <span className="update-stars" aria-label={`คะแนน ${work.score.toFixed(1)}`}>
            {Array.from({ length: 5 }).map((_, i) => (
              <IconStar key={i} size={11} className={i < stars ? 'ic-star on' : 'ic-star off'} />
            ))}
          </span>
          <span className="meta-inline muted"><IconEye size={12} /> {formatCount(work.views)}</span>
        </div>
        {episodes.map((ep) => (
          <div key={ep.id} className="update-ep">
            <span>ตอนที่ {ep.number}</span>
            <span>{relativeTime(ep.published_at)}</span>
          </div>
        ))}
      </div>
    </Link>
  );
}
