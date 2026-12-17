import { useEffect, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import type { Work } from '../lib/types';
import { useSiteAsset } from '../context/SiteAssetsContext';
import { Badge } from './Badge';

export function Cover({
  work, tag, className = '', onOpen, priority = false,
}: {
  work: Pick<Work, 'title' | 'cover_url'> & Partial<Pick<Work, 'cover_tone'>>;
  tag?: ReactNode;
  className?: string;
  /** When set, cover is clickable and opens the resolved image URL. */
  onOpen?: (src: string) => void;
  /** LCP cover on series page — eager + high fetch priority. */
  priority?: boolean;
}) {
  const fallback = useSiteAsset('cover_default');
  const [src, setSrc] = useState(() => work.cover_url?.trim() || fallback);

  useEffect(() => {
    setSrc(work.cover_url?.trim() || fallback);
  }, [work.cover_url, fallback]);

  const img = (
    <img
      src={src}
      alt={work.title}
      width={240}
      height={320}
      sizes="(max-width: 720px) 42vw, 160px"
      loading={priority ? 'eager' : 'lazy'}
      fetchPriority={priority ? 'high' : 'auto'}
      decoding="async"
      onError={() => {
        if (src !== fallback) setSrc(fallback);
      }}
    />
  );

  return (
    <div className={`bk bk-frame${onOpen ? ' is-zoomable' : ''} ${className}`.trim()}>
      <div className="im">
        {onOpen ? (
          <button
            type="button"
            className="cover-zoom-hit"
            aria-label={`ดูปกใหญ่ · ${work.title}`}
            onClick={() => onOpen(src)}
          >
            {img}
          </button>
        ) : (
          img
        )}
        {tag}
      </div>
    </div>
  );
}

export function CoverRailItem({ work, badge }: { work: Work; badge?: ReactNode }) {
  return (
    <Link to={`/works/${work.slug}`} className="item">
      <Cover work={work} tag={badge} />
      <div className="name">{work.title}</div>
      <div className="by">ตัวอย่าง · {work.kind === 'manga' ? 'คอมมิค' : 'นิยาย'}</div>
    </Link>
  );
}

export function WorkListCard({ work }: { work: Work }) {
  return (
    <Link to={`/works/${work.slug}`} className="work-list-card">
      <div className="thumb">
        <Cover work={work} />
      </div>
      <div className="meta">
        <div className="t">{work.title}</div>
        <div className="muted" style={{ fontSize: 12, marginTop: 4 }}>
          {work.author_name} · {work.kind === 'manga' ? 'คอมมิค' : 'นิยาย'} · {work.category}
        </div>
        <div style={{ marginTop: 6, display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          <Badge kind="ex">ตัวอย่าง</Badge>
          <Badge>{work.chapter_count} ตอน</Badge>
        </div>
      </div>
    </Link>
  );
}
