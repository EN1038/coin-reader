import { Link } from 'react-router-dom';
import type { SeriesUpdate } from '../../lib/types';
import { relativeTime } from '../../lib/format';
import { BrandMascot } from '../BrandAssets';
import { IconChevronRight } from '../icons';
import { HomeBookCover, OriginTag, StarScore } from './HomeBookCover';

export function LatestUpdatesSection({
  updates,
  loading,
}: {
  updates: SeriesUpdate[];
  loading?: boolean;
}) {
  const rows = updates.slice(0, 8);

  return (
    <section id="updates" className="card hv7-card-pad reveal" aria-label="อัปเดตตอนล่าสุด">
      <div className="hv7-sec-head">
        <h2>อัปเดตตอนล่าสุด</h2>
        <Link to="/discover?sort=updated" className="link-arrow">
          แสดงทั้งหมด
          <IconChevronRight size={16} />
        </Link>
      </div>

      {loading ? (
        <div className="upd-grid" aria-hidden>
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="hv7-skel" style={{ minHeight: 96 }} />
          ))}
        </div>
      ) : rows.length === 0 ? (
        <div className="hv7-empty">
          <BrandMascot size="sm" />
          <p>ยังไม่มีตอนอัปเดต</p>
        </div>
      ) : (
        <div className="upd-grid">
          {rows.map((row) => {
            const ep = row.episodes[0];
            const chapterLabel = ep
              ? `ตอนที่ ${ep.number}`
              : row.work.chapter_count > 0
                ? `ตอนที่ ${row.work.chapter_count}`
                : 'อัปเดตใหม่';
            const when = ep?.published_at || row.work.latest_at;
            return (
              <Link key={row.work.id} to={`/works/${row.work.slug}`} className="upd lift">
                <span className="upd-cover">
                  <HomeBookCover
                    title={row.work.title}
                    coverUrl={row.work.cover_url}
                    work={row.work}
                  />
                </span>
                <span className="upd-meta">
                  <span className="upd-title-row">
                    <OriginTag origin={row.work.origin} />
                    <strong className="upd-title">{row.work.title}</strong>
                  </span>
                  <span className="upd-author muted">{row.work.author_name || '—'}</span>
                  <span className="upd-chapter">{chapterLabel}</span>
                  <span className="upd-foot">
                    <StarScore score={row.work.score} />
                    {when ? (
                      <span className="upd-when muted">{relativeTime(when)}</span>
                    ) : null}
                  </span>
                </span>
              </Link>
            );
          })}
        </div>
      )}
    </section>
  );
}
