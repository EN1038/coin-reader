import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAdultCatalog } from '../../context/AdultCatalogContext';
import { useSiteAsset } from '../../context/SiteAssetsContext';
import { isAdultEnableHref } from '../../lib/heroBanner';
import { BrandMascot } from '../BrandAssets';
import { toast } from '../Toast';
import { IconChevronLeft, IconChevronRight } from '../icons';

export interface HeroComicItem {
  id: string;
  title: string;
  synopsis?: string | null;
  /** Landscape/CMS banner art (preferred) */
  imageUrl: string;
  /** Narrow-panel thumbnail; falls back to imageUrl */
  thumbUrl?: string;
  href: string;
  /** Empty = hide badge */
  badge?: string | null;
  /** Empty = hide CTA button */
  ctaLabel?: string | null;
  /** Accessible name for full-bleed creatives that hide the visible overlay */
  label?: string | null;
}

const AUTO_MS = 6500;
/** Max side depth shown in the turbine (center ±2). */
const MAX_SLOT = 2;

/** Shortest signed circular distance from active → index, clamped for turbine slots. */
function turbineSlot(index: number, active: number, count: number): number | null {
  if (count <= 1) return 0;
  let d = ((index - active) % count + count) % count;
  if (d > count / 2) d -= count;
  if (Math.abs(d) > MAX_SLOT) return null;
  return d;
}

export function HeroAccordion({ items, loading }: { items: HeroComicItem[]; loading?: boolean }) {
  const navigate = useNavigate();
  const { showAdult, requestEnable } = useAdultCatalog();
  const heroFallback = useSiteAsset('hero_fallback');
  const count = items.length;
  const defaultActive = 0;
  const [active, setActive] = useState(defaultActive);
  const [paused, setPaused] = useState(false);
  const [runKey, setRunKey] = useState(0);
  const reduced = useMemo(
    () => typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches,
    [],
  );
  const touchRef = useRef<{ x: number; y: number } | null>(null);
  const swipedRef = useRef(false);
  const [desktopHero, setDesktopHero] = useState(() => (
    typeof window !== 'undefined' && window.matchMedia('(min-width: 1024px)').matches
  ));

  const itemKey = useMemo(() => items.map((i) => i.id).join('|'), [items]);

  useEffect(() => {
    const mq = window.matchMedia('(min-width: 1024px)');
    const sync = () => setDesktopHero(mq.matches);
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);

  useEffect(() => {
    setActive(defaultActive);
  }, [defaultActive, itemKey]);

  useEffect(() => {
    if (reduced || paused || count < 2) return undefined;
    const t = window.setTimeout(() => {
      setActive((i) => (i + 1) % count);
      setRunKey((k) => k + 1);
    }, AUTO_MS);
    return () => window.clearTimeout(t);
  }, [active, paused, count, reduced, runKey]);

  const onParallax = (e: ReactPointerEvent<HTMLElement>, enabled: boolean) => {
    if (!enabled || reduced) return;
    const el = e.currentTarget;
    const r = el.getBoundingClientRect();
    const px = ((e.clientX - r.left) / r.width) * 2 - 1;
    const py = ((e.clientY - r.top) / r.height) * 2 - 1;
    el.style.setProperty('--px', String(Math.max(-1, Math.min(1, px))));
    el.style.setProperty('--py', String(Math.max(-1, Math.min(1, py))));
  };

  if (loading) {
    return <div className="hv7-skel" style={{ height: 440, borderRadius: 18 }} aria-hidden />;
  }

  if (count === 0) {
    return (
      <section className="card hv7-card-pad reveal" aria-label="แบนเนอร์โปรโมท">
        <div className="hv7-empty">
          <BrandMascot size="md" />
          <strong>ยินดีต้อนรับสู่ Stock Comic</strong>
          <p className="muted">ยังไม่มีแบนเนอร์ — เริ่มสำรวจคลังคอมมิคได้เลย</p>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', justifyContent: 'center' }}>
            <Link to="/discover" className="btn-cobalt">ไปคลังการ์ตูน</Link>
            <Link to="/writer/register" className="btn-gold">สมัคร Creator</Link>
          </div>
        </div>
      </section>
    );
  }

  const single = count === 1;
  const current = items[Math.min(active, count - 1)]!;

  const itemAria = (item: HeroComicItem) => item.label || item.title || item.badge || 'แบนเนอร์';

  const openItem = (item: HeroComicItem) => {
    if (!item.href) return;

    if (isAdultEnableHref(item.href)) {
      if (showAdult) {
        toast.info('เปิดโซน 18+ อยู่แล้ว');
        return;
      }
      requestEnable();
      return;
    }

    const target = new URL(item.href, window.location.origin);
    if (target.origin !== window.location.origin) {
      window.location.assign(target.href);
      return;
    }

    navigate(`${target.pathname}${target.search}${target.hash}`);
  };

  const step = (dir: number) => {
    setActive((i) => (i + dir + count) % count);
    setRunKey((k) => k + 1);
  };

  const goTo = (index: number) => {
    setActive(index);
    setRunKey((k) => k + 1);
  };

  return (
    <section aria-label="แบนเนอร์โปรโมท">
      {desktopHero ? (
      <div
        className={`acc turbine hv7-desktop-only${paused ? ' paused' : ''}${single ? ' is-single' : ''}`}
        onMouseEnter={() => setPaused(true)}
        onMouseLeave={() => setPaused(false)}
        onFocusCapture={() => setPaused(true)}
        onBlurCapture={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node)) setPaused(false);
        }}
      >
        <div className="turbine-stage">
          {items.map((item, index) => {
            const slot = turbineSlot(index, active, count);
            if (slot === null && !single) return null;
            const isActive = index === active || single;
            const art = item.imageUrl || heroFallback;
            const badge = item.badge?.trim() || '';
            const title = item.title?.trim() || '';
            const synopsis = item.synopsis?.trim() || '';
            const cta = item.ctaLabel?.trim() || '';
            const hasOverlay = Boolean(badge || title || synopsis || cta);
            const slotAttr = single ? 0 : (slot ?? 0);
            return (
              <article
                key={item.id}
                className={`panel${isActive ? ' active run' : ''}`}
                data-slot={slotAttr}
                tabIndex={0}
                role="button"
                aria-pressed={isActive}
                aria-label={itemAria(item)}
                onClick={(e) => {
                  if ((e.target as HTMLElement).closest('a,button')) return;
                  if (!isActive) {
                    goTo(index);
                    return;
                  }
                  openItem(item);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    if (!isActive) goTo(index);
                    else openItem(item);
                  }
                  if (e.key === 'ArrowRight') {
                    e.preventDefault();
                    step(1);
                  }
                  if (e.key === 'ArrowLeft') {
                    e.preventDefault();
                    step(-1);
                  }
                }}
                onPointerMove={(e) => onParallax(e, isActive)}
              >
                <img
                  className="art"
                  src={art}
                  alt=""
                  draggable={false}
                  onError={(e) => {
                    const el = e.currentTarget;
                    if (el.dataset.fallback === '1') return;
                    el.dataset.fallback = '1';
                    el.src = heroFallback;
                  }}
                />
                <div className="shade" aria-hidden />
                {hasOverlay && isActive ? <div className="shade-active" aria-hidden /> : null}
                {hasOverlay && isActive ? (
                  <div className="full">
                    {badge ? (
                      <div className="stg">
                        <span className="tag tag-promo">{badge}</span>
                      </div>
                    ) : null}
                    {title ? (
                      <h2 className="stg hero-title" style={{ margin: badge ? '8px 0 6px' : '0 0 6px' }}>
                        {title}
                      </h2>
                    ) : null}
                    {synopsis ? (
                      <p className="stg clamp2" style={{ color: 'rgba(255,255,255,.88)', margin: '0 0 14px', fontSize: '.95rem' }}>
                        {synopsis}
                      </p>
                    ) : null}
                    {cta ? (
                      <div className="stg" style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
                        {isAdultEnableHref(item.href) ? (
                          <button
                            type="button"
                            className="btn-cobalt"
                            onClick={(e) => {
                              e.stopPropagation();
                              openItem(item);
                            }}
                          >
                            {cta}
                          </button>
                        ) : (
                          <Link
                            to={item.href}
                            className="btn-cobalt"
                            onClick={(e) => e.stopPropagation()}
                          >
                            {cta}
                          </Link>
                        )}
                      </div>
                    ) : null}
                  </div>
                ) : null}
                {isActive && !reduced ? (
                  <div className="progress" aria-hidden><i key={runKey} /></div>
                ) : null}
              </article>
            );
          })}
        </div>
        {!single && (
          <>
            <button
              type="button"
              className="acc-nav is-prev"
              aria-label="แบนเนอร์ก่อนหน้า"
              onClick={(e) => {
                e.stopPropagation();
                step(-1);
              }}
            >
              <IconChevronLeft size={18} />
            </button>
            <button
              type="button"
              className="acc-nav is-next"
              aria-label="แบนเนอร์ถัดไป"
              onClick={(e) => {
                e.stopPropagation();
                step(1);
              }}
            >
              <IconChevronRight size={18} />
            </button>
            <div className="acc-dots" role="tablist" aria-label="เลือกแบนเนอร์">
              {items.map((item, index) => (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  className={index === active ? 'on' : undefined}
                  aria-label={itemAria(item)}
                  aria-selected={index === active}
                  onClick={(e) => {
                    e.stopPropagation();
                    goTo(index);
                  }}
                />
              ))}
            </div>
          </>
        )}
      </div>
      ) : null}

      <div
        className="hv7-mobile-only"
        onPointerEnter={() => setPaused(true)}
        onPointerLeave={() => setPaused(false)}
        onFocusCapture={() => setPaused(true)}
        onBlurCapture={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node)) setPaused(false);
        }}
      >
        <div
          className="mhero-card"
          role="link"
          tabIndex={0}
          aria-label={itemAria(current)}
          onClick={() => {
            if (swipedRef.current) {
              swipedRef.current = false;
              return;
            }
            openItem(current);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              openItem(current);
            }
          }}
          onTouchStart={(e) => {
            const t = e.changedTouches[0];
            touchRef.current = { x: t.clientX, y: t.clientY };
            setPaused(true);
          }}
          onTouchEnd={(e) => {
            const start = touchRef.current;
            touchRef.current = null;
            setPaused(false);
            if (!start || count < 2) return;
            const t = e.changedTouches[0];
            const dx = t.clientX - start.x;
            if (Math.abs(dx) < 40) return;
            swipedRef.current = true;
            step(dx < 0 ? 1 : -1);
          }}
        >
          <img
            key={current.id}
            src={current.imageUrl || heroFallback}
            alt=""
            width={1600}
            height={533}
            fetchPriority="high"
            decoding="async"
            onError={(e) => {
              const el = e.currentTarget;
              if (el.dataset.fallback === '1') return;
              el.dataset.fallback = '1';
              el.src = heroFallback;
            }}
          />
          {(current.badge?.trim() || current.title?.trim() || current.ctaLabel?.trim()) ? (
            <>
              <div className="shade-active" style={{ opacity: 1 }} aria-hidden />
              <div className="full">
                {current.badge?.trim() ? (
                  <span className="tag tag-promo">{current.badge.trim()}</span>
                ) : null}
                {current.title?.trim() ? (
                  <h2 className="hero-title">{current.title.trim()}</h2>
                ) : null}
                {current.synopsis?.trim() ? (
                  <p className="clamp2 mhero-synopsis">{current.synopsis.trim()}</p>
                ) : null}
                {current.ctaLabel?.trim() ? (
                  isAdultEnableHref(current.href) ? (
                    <button
                      type="button"
                      className="btn-cobalt"
                      onClick={(e) => {
                        e.stopPropagation();
                        openItem(current);
                      }}
                    >
                      {current.ctaLabel.trim()}
                    </button>
                  ) : (
                    <Link to={current.href} className="btn-cobalt" onClick={(e) => e.stopPropagation()}>
                      {current.ctaLabel.trim()}
                    </Link>
                  )
                ) : null}
              </div>
            </>
          ) : null}
          {!single && (
            <>
              <button
                type="button"
                className="mhero-arrow is-prev"
                aria-label="แบนเนอร์ก่อนหน้า"
                onClick={(e) => {
                  e.stopPropagation();
                  step(-1);
                }}
              >
                <IconChevronLeft size={18} />
              </button>
              <button
                type="button"
                className="mhero-arrow is-next"
                aria-label="แบนเนอร์ถัดไป"
                onClick={(e) => {
                  e.stopPropagation();
                  step(1);
                }}
              >
                <IconChevronRight size={18} />
              </button>
              <div className="mhero-dots" role="tablist" aria-label="เลือกแบนเนอร์">
                {items.map((item, index) => (
                  <button
                    key={item.id}
                    type="button"
                    role="tab"
                    className={index === active ? 'on' : undefined}
                    aria-label={itemAria(item)}
                    aria-selected={index === active}
                    onClick={(e) => {
                      e.stopPropagation();
                      goTo(index);
                    }}
                  />
                ))}
              </div>
            </>
          )}
        </div>
      </div>
    </section>
  );
}
