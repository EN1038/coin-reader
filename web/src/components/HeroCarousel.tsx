import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import type { HeroBanner } from '../lib/types';
import { useSiteAsset } from '../context/SiteAssetsContext';
import { useApp } from '../context/AppContext';

const FADE_MS = 360;
const CREATOR_APPLY_PATH = '/writer/register';

/** Creator promo: guests → login (then register); signed-in readers → writer apply. */
function resolveBannerHref(
  banner: Pick<HeroBanner, 'href' | 'image_url' | 'title'>,
  loggedIn: boolean,
): string {
  const raw = (banner.href || '/discover').trim() || '/discover';
  const path = raw.split('?')[0];
  const isCreatorPromo =
    path === CREATOR_APPLY_PATH
    || path === '/auth/signup'
    || path === '/writer'
    || (banner.image_url || '').includes('hero-creator')
    || (banner.title || '').includes('Creator');
  if (!isCreatorPromo) return raw;
  if (loggedIn) return CREATOR_APPLY_PATH;
  return `/auth/login?next=${encodeURIComponent(CREATOR_APPLY_PATH)}`;
}

export function HeroCarousel({ banners }: { banners: HeroBanner[] }) {
  const { user } = useApp();
  const heroFallback = useSiteAsset('hero_fallback');
  const fallbackSlides = useMemo<HeroBanner[]>(() => [
    {
      id: 'fallback-hero',
      title: 'Stock Comic',
      alt: 'อ่านคอมิกออนไลน์ อัปเดตตอนใหม่ทุกวัน — คลังคอมิกคุณภาพ หลากหลายแนว อ่านได้ฟรี สะดวก ทุกอุปกรณ์',
      image_url: heroFallback,
      href: '/discover',
      sort_order: 1,
      active: true,
    },
    {
      id: 'fallback-hero-creator',
      title: 'สมัครเป็น Creator',
      alt: 'สมัครเป็น Creator — สร้างผลงานการ์ตูน มังงะ และนิยาย เผยแพร่สู่ผู้อ่านทั่วประเทศ',
      image_url: '/brand/hero-creator.webp',
      href: CREATOR_APPLY_PATH,
      sort_order: 2,
      active: true,
    },
  ], [heroFallback]);

  const slides = banners.length ? banners : fallbackSlides;
  const [index, setIndex] = useState(0);
  const current = slides[Math.min(index, slides.length - 1)] ?? fallbackSlides[0];

  const [active, setActive] = useState(current);
  const [outgoing, setOutgoing] = useState<HeroBanner | null>(null);
  const [fadeIn, setFadeIn] = useState(true);
  const activeIdRef = useRef(current.id);
  const bannerTo = resolveBannerHref(active, Boolean(user));

  useEffect(() => {
    setIndex(0);
  }, [slides.length, slides[0]?.id]);

  useEffect(() => {
    if (slides.length < 2) return undefined;
    const t = window.setInterval(() => {
      setIndex((i) => (i + 1) % slides.length);
    }, 5000);
    return () => window.clearInterval(t);
  }, [slides.length]);

  useEffect(() => {
    if (current.id === activeIdRef.current) {
      setActive(current);
      return undefined;
    }
    activeIdRef.current = current.id;
    setOutgoing(active);
    setActive(current);
    setFadeIn(false);
    const raf = window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => setFadeIn(true));
    });
    const clear = window.setTimeout(() => setOutgoing(null), FADE_MS);
    return () => {
      window.cancelAnimationFrame(raf);
      window.clearTimeout(clear);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only swap on slide identity
  }, [current]);

  return (
    <section className="cm-hero" aria-label="แบนเนอร์โปรโมท">
      <div className="cm-hero-carousel">
        <Link
          to={bannerTo}
          className="cm-hero-banner"
          aria-label={active.title || 'เริ่มอ่านเลย'}
        >
          <span className="cm-hero-slides">
            {outgoing && (
              <img
                className="cm-hero-slide is-out"
                src={outgoing.image_url || heroFallback}
                alt=""
                width={1600}
                height={520}
                decoding="async"
                aria-hidden
                onError={(e) => {
                  const el = e.currentTarget;
                  if (el.dataset.fallback === '1') return;
                  el.dataset.fallback = '1';
                  el.src = heroFallback;
                }}
              />
            )}
            <img
              key={active.id}
              className={`cm-hero-slide is-in${fadeIn ? ' on' : ''}`}
              src={active.image_url || heroFallback}
              alt={active.alt || active.title || 'แบนเนอร์'}
              width={1600}
              height={520}
              decoding="async"
              fetchPriority="high"
              onError={(e) => {
                const el = e.currentTarget;
                if (el.dataset.fallback === '1') return;
                el.dataset.fallback = '1';
                el.src = heroFallback;
              }}
            />
          </span>
        </Link>
        {slides.length > 1 && (
          <div className="cm-hero-dots" role="tablist" aria-label="สไลด์แบนเนอร์">
            {slides.map((s, i) => (
              <button
                key={s.id}
                type="button"
                role="tab"
                aria-selected={i === index}
                className={`cm-hero-dot${i === index ? ' on' : ''}`}
                onClick={() => setIndex(i)}
              >
                <span className="sr-only">{s.title || `สไลด์ ${i + 1}`}</span>
              </button>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
