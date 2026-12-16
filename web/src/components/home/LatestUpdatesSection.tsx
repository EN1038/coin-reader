import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import type { SeriesUpdate } from '../../lib/types';
import { relativeTime } from '../../lib/format';
import { BrandMascot } from '../BrandAssets';
import { CategoryPills } from '../CategoryPills';
import { IconChevronLeft, IconChevronRight } from '../icons';
import { HomeBookCover, OriginTag, StarScore } from './HomeBookCover';

const PAGE_SIZE = 16;

/** Build a compact page list like 1 … 4 5 6 … 12 */
function pageItems(current: number, total: number): Array<number | 'gap'> {
  if (total <= 7) return Array.from({ length: total }, (_, i) => i);
  const items: Array<number | 'gap'> = [];
  const push = (v: number | 'gap') => {
    if (items[items.length - 1] === v) return;
    items.push(v);
  };
  push(0);
  const start = Math.max(1, current - 1);
  const end = Math.min(total - 2, current + 1);
  if (start > 1) push('gap');
  for (let i = start; i <= end; i += 1) push(i);
  if (end < total - 2) push('gap');
  push(total - 1);
  return items;
}

export function LatestUpdatesSection({
  updates,
  loading,
}: {
  updates: SeriesUpdate[];
  loading?: boolean;
}) {
  const [page, setPage] = useState(0);
  const totalPages = Math.max(1, Math.ceil(updates.length / PAGE_SIZE));
  const pages = useMemo(() => pageItems(page, totalPages), [page, totalPages]);

  useEffect(() => {
    setPage(0);
  }, [updates]);

  useEffect(() => {
    if (page > totalPages - 1) setPage(Math.max(0, totalPages - 1));
  }, [page, totalPages]);

  const rows = useMemo(() => {
    const start = page * PAGE_SIZE;
    return updates.slice(start, start + PAGE_SIZE);
  }, [updates, page]);

  const go = (next: number) => {
    setPage(Math.max(0, Math.min(totalPages - 1, next)));
    const el = document.getElementById('updates');
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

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
          {Array.from({ length: 8 }).map((_, i) => (
            <div key={i} className="hv7-skel" style={{ minHeight: 96 }} />
          ))}
        </div>
      ) : rows.length === 0 ? (
        <div className="hv7-empty">
          <BrandMascot size="sm" />
          <p>ยังไม่มีตอนอัปเดต</p>
        </div>
      ) : (
        <>
          <div className="upd-grid" key={page}>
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
                    </span>
                    <strong className="upd-title">{row.work.title}</strong>
                    <CategoryPills category={row.work.category} rating={row.work.rating} />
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

          {totalPages > 1 ? (
            <div className="cm-pager hv7-upd-pager" role="navigation" aria-label="หน้าอัปเดตตอนล่าสุด">
              <button
                type="button"
                className="cm-pager-btn"
                aria-label="หน้าก่อนหน้า"
                disabled={page <= 0}
                onClick={() => go(page - 1)}
              >
                <IconChevronLeft size={18} />
              </button>
              <div className="hv7-page-nums" aria-live="polite">
                {pages.map((item, idx) => (
                  item === 'gap' ? (
                    <span key={`gap-${idx}`} className="hv7-page-gap" aria-hidden>
                      …
                    </span>
                  ) : (
                    <button
                      key={item}
                      type="button"
                      className={`hv7-page-num${item === page ? ' is-active' : ''}`}
                      aria-label={`หน้า ${item + 1}`}
                      aria-current={item === page ? 'page' : undefined}
                      onClick={() => go(item)}
                    >
                      {item + 1}
                    </button>
                  )
                ))}
              </div>
              <button
                type="button"
                className="cm-pager-btn"
                aria-label="หน้าถัดไป"
                disabled={page >= totalPages - 1}
                onClick={() => go(page + 1)}
              >
                <IconChevronRight size={18} />
              </button>
            </div>
          ) : null}
        </>
      )}
    </section>
  );
}
