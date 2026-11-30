import { useState } from 'react';
import { Link } from 'react-router-dom';
import type { Work } from '../../lib/types';
import { BrandMascot } from '../BrandAssets';
import { IconChevronRight } from '../icons';
import { HomeBookCover, StarScore } from './HomeBookCover';
import { SlidingTabs } from './SlidingTabs';

type TabKey = 'best' | 'fav' | 'mark';

const TABS: { key: TabKey; label: string; short: string; moreTo: string }[] = [
  { key: 'best', label: 'ขายดี ประจำสัปดาห์', short: 'ขายดี', moreTo: '/ranking?tab=weekly' },
  { key: 'fav', label: 'ผู้คนชื่นชอบ ประจำสัปดาห์', short: 'ชื่นชอบ', moreTo: '/discover?sort=rating' },
  { key: 'mark', label: 'บุ๊คมาร์ค ประจำสัปดาห์', short: 'บุ๊คมาร์ค', moreTo: '/discover' },
];

export function WeeklyCuratedTabs({
  best,
  loved,
  bookmarks,
  loading,
}: {
  best: Work[];
  loved: Work[];
  bookmarks: Work[];
  loading?: boolean;
}) {
  const [tab, setTab] = useState<TabKey>('best');
  const map: Record<TabKey, Work[]> = { best, fav: loved, mark: bookmarks };
  const works = map[tab].slice(0, 5);
  const moreTo = TABS.find((t) => t.key === tab)?.moreTo || '/discover';

  return (
    <section className="card hv7-card-pad reveal" aria-label="รายการประจำสัปดาห์">
      <div className="hv7-sec-head">
        <SlidingTabs
          ariaLabel="รายการประจำสัปดาห์"
          value={tab}
          onChange={(k) => setTab(k as TabKey)}
          items={TABS.map((t) => ({
            key: t.key,
            ariaLabel: t.label,
            label: (
              <>
                <span className="tab-full">{t.label}</span>
                <span className="tab-short">{t.short}</span>
              </>
            ),
          }))}
        />
        <Link to={moreTo} className="link-arrow">
          ดูทั้งหมด
          <IconChevronRight size={16} />
        </Link>
      </div>

      {loading ? (
        <div className="weekly-grid" aria-hidden>
          {Array.from({ length: 5 }).map((_, i) => (
            <div key={i} className="hv7-skel" style={{ aspectRatio: '5/7' }} />
          ))}
        </div>
      ) : works.length === 0 ? (
        <div className="hv7-empty">
          <BrandMascot size="sm" />
          <p>ยังไม่มีรายการในแท็บนี้</p>
        </div>
      ) : (
        <div className="weekly-grid noscroll fx-in" key={tab}>
          {works.map((w) => (
            <Link key={w.id} to={`/works/${w.slug}`} className="lift weekly-card" style={{ textDecoration: 'none' }}>
              <HomeBookCover
                title={w.title}
                coverUrl={w.cover_url}
                work={w}
                badge={w.is_new ? <span className="badge-new">ใหม่</span> : undefined}
              />
              <strong className="weekly-card-title">
                {w.title}
              </strong>
              <div className="weekly-card-meta">
                <span className="weekly-card-author muted">{w.author_name || '—'}</span>
                <StarScore score={w.score} />
              </div>
            </Link>
          ))}
        </div>
      )}
    </section>
  );
}
