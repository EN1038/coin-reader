import { useState } from 'react';
import { Link } from 'react-router-dom';
import type { Work } from '../../lib/types';
import { AgeRatingBadge } from '../AgeRatingBadge';
import { BrandMascot } from '../BrandAssets';
import { IconChevronRight } from '../icons';
import { HomeBookCover, OriginTag, StarScore } from './HomeBookCover';
import { SlidingTabs } from './SlidingTabs';

type RankPeriod = 'weekly' | 'monthly' | 'all';

export function PopularityRankingCard({
  weekly,
  monthly,
  all,
  loading,
}: {
  weekly: Work[];
  monthly: Work[];
  all: Work[];
  loading?: boolean;
}) {
  const [period, setPeriod] = useState<RankPeriod>('weekly');
  const map: Record<RankPeriod, Work[]> = { weekly, monthly, all };
  const ranking = map[period].slice(0, 5);

  return (
    <section className="card hv7-card-pad reveal" aria-label="อันดับยอดนิยม">
      <div className="hv7-sec-head">
        <h2>อันดับยอดนิยม</h2>
        <Link to="/ranking" className="link-arrow">
          ทั้งหมด
          <IconChevronRight size={16} />
        </Link>
      </div>

      <SlidingTabs
        className="w-full"
        ariaLabel="ช่วงเวลาอันดับ"
        value={period}
        onChange={(k) => setPeriod(k as RankPeriod)}
        items={[
          { key: 'weekly', label: 'รายสัปดาห์' },
          { key: 'monthly', label: 'รายเดือน' },
          { key: 'all', label: 'ทั้งหมด' },
        ]}
      />

      {loading ? (
        <div style={{ marginTop: 12 }} className="hv7-skel" aria-hidden />
      ) : ranking.length === 0 ? (
        <div className="hv7-empty">
          <BrandMascot size="sm" />
          <p>ยังไม่มีอันดับ</p>
        </div>
      ) : (
        <ol style={{ listStyle: 'none', margin: '12px 0 0', padding: 0 }} className="fx-in" key={period}>
          {ranking.map((w, i) => {
            const rank = i + 1;
            return (
              <li key={w.id}>
                <Link to={`/works/${w.slug}`} className="rank-row lift">
                  <span className={`rank-num ${rank <= 3 ? 'r1' : 'muted'}`}>{rank}</span>
                  <span className="rank-cover">
                    <HomeBookCover title={w.title} coverUrl={w.cover_url} />
                  </span>
                  <span className="rank-meta">
                    <span className="rank-main">
                      <strong className="rank-title">{w.title}</strong>
                      <span className="rank-chapters muted">{w.chapter_count} ตอน</span>
                      <StarScore score={w.score} />
                    </span>
                    <span className="rank-tags">
                      <OriginTag origin={w.origin} />
                      <AgeRatingBadge work={w} />
                    </span>
                  </span>
                </Link>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}
