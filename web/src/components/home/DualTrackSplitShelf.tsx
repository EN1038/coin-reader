import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import type { Work } from '../../lib/types';
import { COVER_COMING_SOON } from '../../lib/brand';
import { formatCount } from '../../lib/format';
import { useSiteAsset } from '../../context/SiteAssetsContext';
import { BrandMascot } from '../BrandAssets';
import { AgeRatingBadge } from '../AgeRatingBadge';
import { CategoryPills } from '../CategoryPills';
import { IconBook, IconChevronLeft, IconChevronRight, IconSparkles } from '../icons';

const SHELF_CAP = 30;
/** Desktop: 2×3. Mobile: 2×2. */
const PAGE_SIZE_DESKTOP = 6;
const PAGE_SIZE_MOBILE = 4;
const AUTO_SCROLL_MS = 4500;
const SMOOTH_MS = 650;

function chunkWorks(works: Work[], size: number): Work[][] {
  if (works.length === 0) return [];
  const pages: Work[][] = [];
  for (let i = 0; i < works.length; i += size) {
    pages.push(works.slice(i, i + size));
  }
  return pages;
}

/** Pad incomplete pages with blank covers so the shelf grid looks full. */
function padPage(page: Work[], size: number): Array<Work | null> {
  if (page.length >= size) return page;
  return [...page, ...Array.from({ length: size - page.length }, () => null)];
}

function BlankBook() {
  return (
    <span className="vol is-blank" aria-hidden>
      <span className="book">
        <span className="bcover bcover-blank">
          <img className="blank-mascot" src={COVER_COMING_SOON} alt="" decoding="async" />
          <span className="blank-label">เร็วๆ นี้</span>
        </span>
      </span>
      <span className="vol-meta vol-meta-blank" />
    </span>
  );
}

function useShelfPageSize() {
  const [pageSize, setPageSize] = useState(() => (
    typeof window !== 'undefined' && window.matchMedia('(max-width:767px)').matches
      ? PAGE_SIZE_MOBILE
      : PAGE_SIZE_DESKTOP
  ));

  useEffect(() => {
    const mq = window.matchMedia('(max-width:767px)');
    const apply = () => setPageSize(mq.matches ? PAGE_SIZE_MOBILE : PAGE_SIZE_DESKTOP);
    apply();
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, []);

  return pageSize;
}

function ShelfTrack({
  title,
  moreTo,
  works,
  grape,
  emptyLabel,
  emptyCta,
}: {
  title: string;
  moreTo: string;
  works: Work[];
  grape?: boolean;
  emptyLabel: string;
  emptyCta?: { to: string; label: string };
}) {
  const fallback = useSiteAsset('cover_default');
  const railRef = useRef<HTMLDivElement>(null);
  const loopingRef = useRef(false);
  const [paused, setPaused] = useState(false);
  const pageSize = useShelfPageSize();
  const shown = works.slice(0, SHELF_CAP);
  const pages = chunkWorks(shown, pageSize);
  const loop = pages.length >= 2;
  /** Duplicate the set so we can wrap without a reverse-scroll jump. */
  const displayPages = useMemo(
    () => (loop ? [...pages, ...pages] : pages),
    [loop, pages],
  );
  const reduced = useMemo(
    () => typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches,
    [],
  );

  const setWidth = () => {
    const el = railRef.current;
    if (!el) return 0;
    return el.clientWidth * pages.length;
  };

  /** Keep scrollLeft inside the first copy after a seamless wrap. */
  const normalizeLoop = () => {
    const el = railRef.current;
    if (!el || !loop || loopingRef.current) return;
    const oneSet = setWidth();
    if (oneSet <= 0) return;
    if (el.scrollLeft >= oneSet - 1) {
      loopingRef.current = true;
      el.scrollLeft -= oneSet;
      requestAnimationFrame(() => {
        loopingRef.current = false;
      });
    }
  };

  const scrollByPage = (dir: -1 | 1) => {
    const el = railRef.current;
    if (!el) return;
    const pageW = el.clientWidth;
    const oneSet = setWidth();
    if (loop && oneSet > 0) {
      if (dir < 0 && el.scrollLeft <= 2) {
        el.scrollLeft += oneSet;
      } else if (dir > 0 && el.scrollLeft >= oneSet - 2) {
        el.scrollLeft -= oneSet;
      }
    }
    el.scrollBy({ left: pageW * dir, behavior: 'smooth' });
    if (loop) {
      window.setTimeout(normalizeLoop, SMOOTH_MS);
    }
  };

  const scrollToNextPage = () => {
    const el = railRef.current;
    if (!el || pages.length < 2) return;
    const pageW = el.clientWidth;
    const oneSet = setWidth();
    if (oneSet <= 0) return;
    // If already in the duplicate zone, snap back first (instant) then advance
    if (el.scrollLeft >= oneSet - 2) {
      el.scrollLeft -= oneSet;
    }
    el.scrollBy({ left: pageW, behavior: 'smooth' });
    window.setTimeout(normalizeLoop, SMOOTH_MS);
  };

  useEffect(() => {
    if (reduced || paused || pages.length < 2) return undefined;
    const t = window.setInterval(scrollToNextPage, AUTO_SCROLL_MS);
    return () => window.clearInterval(t);
  }, [paused, pages.length, reduced, pageSize]);

  useEffect(() => {
    const el = railRef.current;
    if (!el || !loop) return undefined;
    const onScroll = () => {
      if (loopingRef.current) return;
      const oneSet = setWidth();
      if (oneSet <= 0) return;
      // Instant wrap while dragging / momentum scrolling
      if (el.scrollLeft >= oneSet) {
        loopingRef.current = true;
        el.scrollLeft -= oneSet;
        requestAnimationFrame(() => {
          loopingRef.current = false;
        });
      }
    };
    el.addEventListener('scroll', onScroll, { passive: true });
    return () => el.removeEventListener('scroll', onScroll);
  }, [loop, pages.length, pageSize]);

  return (
    <div className={`card shelf-card reveal`}>
      <div className="shelf-head">
        <div className="shelf-head-main">
          <span className={`shelf-icon${grape ? ' is-grape' : ''}`} aria-hidden>
            {grape ? <IconSparkles size={20} /> : <IconBook size={20} />}
          </span>
          <div className="shelf-head-copy">
            <h3>{title}</h3>
          </div>
        </div>
        <Link to={moreTo} className="link-arrow">
          ดูทั้งหมด
          <IconChevronRight size={16} />
        </Link>
      </div>

      <div className="shelf-box shelf-box-2x3">
        <span className="wall-l" aria-hidden />
        <span className="wall-r" aria-hidden />
        <span className="ceil" aria-hidden />
        <span className="floor" aria-hidden />

        {shown.length === 0 ? (
          <div className="hv7-empty" style={{ position: 'relative', zIndex: 2, paddingBottom: 36 }}>
            <BrandMascot size="sm" />
            <p>{emptyLabel}</p>
            {emptyCta && (
              <Link to={emptyCta.to} className="btn-cobalt">{emptyCta.label}</Link>
            )}
          </div>
        ) : (
          <div
            className={`shelf-rail-wrap${paused ? ' is-paused' : ''}`}
            onMouseEnter={() => setPaused(true)}
            onMouseLeave={() => setPaused(false)}
            onFocusCapture={() => setPaused(true)}
            onBlurCapture={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node)) setPaused(false);
            }}
          >
            {pages.length > 1 ? (
              <>
                <button
                  type="button"
                  className="shelf-rail-nav is-prev"
                  aria-label={`เลื่อน${title}ไปทางซ้าย`}
                  onClick={() => scrollByPage(-1)}
                >
                  <IconChevronLeft size={18} />
                </button>
                <button
                  type="button"
                  className="shelf-rail-nav is-next"
                  aria-label={`เลื่อน${title}ไปทางขวา`}
                  onClick={() => scrollByPage(1)}
                >
                  <IconChevronRight size={18} />
                </button>
              </>
            ) : null}
            <div className="books-pages" ref={railRef}>
              {displayPages.map((page, pageIndex) => {
                const logical = pageIndex % pages.length;
                const copy = Math.floor(pageIndex / pages.length);
                return (
                  <div
                    key={`page-${copy}-${logical}`}
                    className="books books-page"
                    aria-hidden={copy > 0}
                    aria-label={copy === 0 ? `${title} ชุดที่ ${logical + 1}` : undefined}
                  >
                    {padPage(page, pageSize).map((w, slot) => (
                      w ? (
                        <Link
                          key={`${copy}-${w.id}`}
                          to={`/works/${w.slug}`}
                          className="vol"
                          aria-label={w.title}
                          tabIndex={copy > 0 ? -1 : undefined}
                        >
                          <span className="book">
                            <span className="bcover">
                              <img
                                src={w.cover_url?.trim() || fallback}
                                alt=""
                                width={180}
                                height={240}
                                loading="lazy"
                                decoding="async"
                              />
                              <span className="cover-badges"><AgeRatingBadge work={w} /></span>
                            </span>
                          </span>
                          <span className="vol-meta">
                            <span className="vol-title">{w.title}</span>
                            <span className="vol-foot">
                              <CategoryPills category={w.category} rating={w.rating} />
                              <span className="vol-views">{formatCount(w.views)}</span>
                            </span>
                          </span>
                        </Link>
                      ) : (
                        <BlankBook key={`blank-${copy}-${logical}-${slot}`} />
                      )
                    ))}
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export function DualTrackSplitShelf({
  translated,
  canvas,
  loading,
}: {
  translated: Work[];
  canvas: Work[];
  loading?: boolean;
}) {
  if (loading) {
    return (
      <div className="hv7-split" aria-hidden>
        <div className="hv7-skel" style={{ minHeight: 380 }} />
        <div className="hv7-skel" style={{ minHeight: 380 }} />
      </div>
    );
  }

  return (
    <section className="hv7-split" aria-label="ชั้นวางหนังสือแนะนำ">
      <ShelfTrack
        title="Original"
        moreTo="/discover?origin=original&sort=latest"
        works={canvas}
        grape
        emptyLabel="Original ยังไม่มีเรื่องบนชั้นนี้"
        emptyCta={{ to: '/writer/register', label: 'ส่งผลงาน Original เรื่องแรก' }}
      />
      <ShelfTrack
        title="Fan - Comic"
        moreTo="/discover?origin=translation&sort=latest"
        works={translated}
        emptyLabel="กำลังเตรียม Fan-Comic ขึ้นชั้นนี้"
      />
    </section>
  );
}
