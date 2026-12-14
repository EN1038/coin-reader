import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { Link } from 'react-router-dom';
import type { Work } from '../../lib/types';
import { BrandMascot } from '../BrandAssets';
import { IconChevronLeft, IconChevronRight } from '../icons';
import { HomeBookCover, StarScore } from './HomeBookCover';
import { SlidingTabs } from './SlidingTabs';

type TabKey = 'best' | 'fav' | 'mark';

const TABS: { key: TabKey; label: string; short: string; moreTo: string }[] = [
  { key: 'best', label: 'ขายดี ประจำสัปดาห์', short: 'ขายดี', moreTo: '/ranking?tab=weekly' },
  { key: 'fav', label: 'ผู้คนชื่นชอบ ประจำสัปดาห์', short: 'ชื่นชอบ', moreTo: '/discover?sort=rating' },
  { key: 'mark', label: 'บุ๊คมาร์ค ประจำสัปดาห์', short: 'บุ๊คมาร์ค', moreTo: '/discover' },
];

const WEEKLY_SIZE = 10;
/** Continuous drift speed (px / second) via GPU transform. */
const AUTO_SPEED = 24;

function WeeklyCard({
  work,
  copy,
}: {
  work: Work;
  copy: number;
}) {
  return (
    <Link
      to={`/works/${work.slug}`}
      className="lift weekly-card"
      style={{ textDecoration: 'none' }}
      tabIndex={copy > 0 ? -1 : undefined}
      aria-hidden={copy > 0}
    >
      <HomeBookCover
        title={work.title}
        coverUrl={work.cover_url}
        work={work}
        badge={work.is_new ? <span className="badge-new">ใหม่</span> : undefined}
      />
      <strong className="weekly-card-title">{work.title}</strong>
      <div className="weekly-card-meta">
        <span className="weekly-card-author muted">{work.author_name || '—'}</span>
        <StarScore score={work.score} />
      </div>
    </Link>
  );
}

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
  const [paused, setPaused] = useState(false);
  const viewportRef = useRef<HTMLDivElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const offsetRef = useRef(0);
  const nudgeRafRef = useRef(0);
  const map: Record<TabKey, Work[]> = { best, fav: loved, mark: bookmarks };
  const works = map[tab].slice(0, WEEKLY_SIZE);
  const moreTo = TABS.find((t) => t.key === tab)?.moreTo || '/discover';
  const canLoop = works.length >= 4;
  const reduced = useMemo(
    () => typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches,
    [],
  );

  const applyOffset = (next: number) => {
    const track = trackRef.current;
    if (!track) return;
    const half = canLoop ? track.scrollWidth / 2 : 0;
    let x = next;
    if (canLoop && half > 0) {
      while (x >= half) x -= half;
      while (x < 0) x += half;
    }
    offsetRef.current = x;
    track.style.transform = `translate3d(${-x}px, 0, 0)`;
  };

  const nudge = (dir: -1 | 1) => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    const delta = Math.max(viewport.clientWidth * 0.7, 140) * dir;
    if (reduced) {
      applyOffset(offsetRef.current + delta);
      return;
    }
    if (nudgeRafRef.current) window.cancelAnimationFrame(nudgeRafRef.current);
    const from = offsetRef.current;
    const to = from + delta;
    const duration = 420;
    const start = performance.now();
    const easeOutCubic = (t: number) => 1 - (1 - t) ** 3;
    const step = (now: number) => {
      const t = Math.min(1, (now - start) / duration);
      applyOffset(from + (to - from) * easeOutCubic(t));
      if (t < 1) nudgeRafRef.current = requestAnimationFrame(step);
      else nudgeRafRef.current = 0;
    };
    nudgeRafRef.current = requestAnimationFrame(step);
  };

  useEffect(() => {
    offsetRef.current = 0;
    if (nudgeRafRef.current) {
      window.cancelAnimationFrame(nudgeRafRef.current);
      nudgeRafRef.current = 0;
    }
    if (trackRef.current) trackRef.current.style.transform = 'translate3d(0,0,0)';
  }, [tab]);

  useEffect(() => () => {
    if (nudgeRafRef.current) window.cancelAnimationFrame(nudgeRafRef.current);
  }, []);

  useEffect(() => {
    if (reduced || paused || !canLoop || loading || nudgeRafRef.current) return undefined;
    let raf = 0;
    let last = performance.now();
    const tick = (now: number) => {
      if (nudgeRafRef.current) {
        raf = requestAnimationFrame(tick);
        return;
      }
      const dt = Math.min(48, now - last);
      last = now;
      applyOffset(offsetRef.current + (AUTO_SPEED * dt) / 1000);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(raf);
  }, [paused, canLoop, reduced, loading, tab, works.length]);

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
        <div className="weekly-grid weekly-rail" aria-hidden>
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="hv7-skel" style={{ aspectRatio: '5/7' }} />
          ))}
        </div>
      ) : works.length === 0 ? (
        <div className="hv7-empty">
          <BrandMascot size="sm" />
          <p>ยังไม่มีรายการในแท็บนี้</p>
        </div>
      ) : (
        <div
          className={`weekly-rail-wrap${paused ? ' is-paused' : ''}`}
          onMouseEnter={() => setPaused(true)}
          onMouseLeave={() => setPaused(false)}
          onFocusCapture={() => setPaused(true)}
          onBlurCapture={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node)) setPaused(false);
          }}
        >
          {works.length > 5 ? (
            <>
              <button
                type="button"
                className="weekly-rail-nav is-prev"
                aria-label="เลื่อนไปทางซ้าย"
                onClick={() => nudge(-1)}
              >
                <IconChevronLeft size={18} />
              </button>
              <button
                type="button"
                className="weekly-rail-nav is-next"
                aria-label="เลื่อนไปทางขวา"
                onClick={() => nudge(1)}
              >
                <IconChevronRight size={18} />
              </button>
            </>
          ) : null}
          <div
            className="weekly-marquee-viewport"
            ref={viewportRef}
            style={{ '--weekly-fill': String(Math.min(Math.max(works.length, 3), 6)) } as CSSProperties}
          >
            <div
              className={`weekly-marquee-track${canLoop ? ' is-looping' : ''}`}
              ref={trackRef}
              key={tab}
            >
              {works.map((w) => (
                <WeeklyCard key={`a-${w.id}`} work={w} copy={0} />
              ))}
              {canLoop
                ? works.map((w) => (
                    <WeeklyCard key={`b-${w.id}`} work={w} copy={1} />
                  ))
                : null}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
