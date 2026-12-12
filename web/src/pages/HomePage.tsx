import { useEffect, useMemo, useState } from 'react';
import { api } from '../lib/supabase';
import type { HeroBanner, ReadingProgress, SeriesUpdate, Work } from '../lib/types';
import { useAdultCatalog } from '../context/AdultCatalogContext';
import { useApp } from '../context/AppContext';
import { useSiteAsset } from '../context/SiteAssetsContext';
import {
  resolveBannerHref,
  workSlugFromHref,
} from '../lib/heroBanner';
import { SiteFooter } from '../components/SiteFooter';
import { ContinueReadingCard, type ContinueItem } from '../components/home/ContinueReadingCard';
import { DualTrackSplitShelf } from '../components/home/DualTrackSplitShelf';
import { HeroAccordion, type HeroComicItem } from '../components/home/HeroAccordion';
import { LatestUpdatesSection } from '../components/home/LatestUpdatesSection';
import { PopularityRankingCard } from '../components/home/PopularityRankingCard';
import { WeeklyCuratedTabs } from '../components/home/WeeklyCuratedTabs';

const RAIL_SIZE = 10;
const UPDATES_FETCH = 40;
const UPDATES_POOL = 80;
const HERO_SIZE = 5;
const SHELF_SIZE = 30;

function byLatestUpdate(a: Work, b: Work) {
  return +new Date(b.latest_at) - +new Date(a.latest_at);
}

function isTranslated(w: Work) {
  return w.origin === 'translation';
}

/** Map CMS hero_banners — overlay fields empty ⇒ hidden on homepage (no invented defaults). */
function toHeroItems(
  works: Work[],
  banners: HeroBanner[],
  loggedIn: boolean,
  heroFallback: string,
): HeroComicItem[] {
  const bySlug = new Map(works.map((w) => [w.slug, w]));
  const slides = banners.length
    ? banners
    : [
        {
          id: 'fallback-hero',
          title: 'Stock Comic',
          alt: 'อ่านคอมิกออนไลน์ อัปเดตตอนใหม่ทุกวัน — คลังคอมิกคุณภาพ หลากหลายแนว อ่านได้ฟรี สะดวก ทุกอุปกรณ์',
          image_url: heroFallback,
          href: '/discover',
          badge: '',
          cta_label: 'เริ่มอ่านเลย',
          sort_order: 1,
          active: true,
        },
        {
          id: 'fallback-hero-creator',
          title: 'สมัครเป็น Creator',
          alt: 'สมัครเป็น Creator — สร้างผลงานการ์ตูน มังงะ และนิยาย เผยแพร่สู่ผู้อ่านทั่วประเทศ',
          image_url: '/brand/hero-creator.webp',
          href: '/writer/register',
          badge: '',
          cta_label: 'สมัคร Creator',
          sort_order: 2,
          active: true,
        },
      ] satisfies HeroBanner[];

  return slides.slice(0, HERO_SIZE).map((b) => {
    const href = resolveBannerHref(b, loggedIn);
    const slug = workSlugFromHref(b.href || '');
    const work = slug ? bySlug.get(slug) : undefined;
    // Designed brand creatives already contain headline, body, and CTA.
    // Painting the same copy on top crops and collides with the artwork.
    const designedFallback = b.id === 'fallback-hero' || b.id === 'fallback-hero-creator';

    return {
      id: `banner-${b.id}`,
      title: designedFallback ? '' : (b.title || '').trim(),
      synopsis: designedFallback ? null : ((b.alt || '').trim() || null),
      label: (b.alt || b.title || '').trim() || null,
      imageUrl: b.image_url || work?.cover_url || heroFallback,
      thumbUrl: work?.cover_url || b.image_url || heroFallback,
      href,
      badge: designedFallback ? null : ((b.badge || '').trim() || null),
      ctaLabel: designedFallback ? null : ((b.cta_label || '').trim() || null),
    };
  });
}

export function HomePage() {
  const { user } = useApp();
  const { revision: adultRevision } = useAdultCatalog();
  const heroFallback = useSiteAsset('hero_fallback');
  const [works, setWorks] = useState<Work[]>([]);
  const [banners, setBanners] = useState<HeroBanner[]>([]);
  const [continueItems, setContinueItems] = useState<ContinueItem[]>([]);
  const [updates, setUpdates] = useState<SeriesUpdate[]>([]);
  const [loading, setLoading] = useState(true);
  const [updatesLoading, setUpdatesLoading] = useState(true);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    void (async () => {
      const [worksRes, bannersRes] = await Promise.allSettled([
        api.listWorks({ kind: 'manga' }),
        api.listBanners(true),
      ]);
      if (!alive) return;

      const all = worksRes.status === 'fulfilled' ? worksRes.value : [];
      setWorks(all);
      setBanners(bannersRes.status === 'fulfilled' ? bannersRes.value : []);

      if (!user) {
        setContinueItems([]);
      } else {
        try {
          const history = await api.listHistory();
          const items = await buildContinue(all, history.slice(0, 5));
          if (alive) setContinueItems(items);
        } catch {
          if (alive) setContinueItems([]);
        }
      }
      if (alive) setLoading(false);
    })();
    return () => {
      alive = false;
    };
  }, [user, adultRevision]);

  useEffect(() => {
    let alive = true;
    setUpdatesLoading(true);
    api.listRecentUpdates(UPDATES_FETCH)
      .then((rows) => {
        if (alive) setUpdates(rows);
      })
      .catch(() => {
        if (alive) setUpdates([]);
      })
      .finally(() => {
        if (alive) setUpdatesLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [adultRevision]);

  useEffect(() => {
    const root = document.querySelector('.home-v7');
    if (!root) return undefined;

    const reveal = (el: Element) => {
      el.classList.add('in', 'is-revealed');
    };

    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      root.querySelectorAll('.reveal, .motion-reveal').forEach(reveal);
      return undefined;
    }

    const nodes = [...root.querySelectorAll('.reveal, .motion-reveal')].filter(
      (el) => el instanceof HTMLElement && !el.classList.contains('in'),
    );
    if (!nodes.length) return undefined;

    const io = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          reveal(entry.target);
          io.unobserve(entry.target);
        }
      },
      { threshold: 0.05, rootMargin: '0px 0px -4% 0px' },
    );
    for (const node of nodes) io.observe(node);

    const paint = () => {
      for (const node of nodes) {
        if (!(node instanceof HTMLElement) || node.classList.contains('in')) continue;
        const rect = node.getBoundingClientRect();
        if (rect.top < window.innerHeight * 0.96 && rect.bottom > 0) {
          reveal(node);
          io.unobserve(node);
        }
      }
    };
    const raf = window.requestAnimationFrame(() => {
      paint();
      window.requestAnimationFrame(paint);
    });
    // Safety net: never leave homepage sections invisible after load
    const failsafe = window.setTimeout(() => {
      root.querySelectorAll('.reveal, .motion-reveal').forEach(reveal);
    }, 1200);

    return () => {
      window.cancelAnimationFrame(raf);
      window.clearTimeout(failsafe);
      io.disconnect();
    };
  }, [loading, updatesLoading, works.length]);

  const heroItems = useMemo(
    () => toHeroItems(works, banners, Boolean(user), heroFallback),
    [works, banners, user, heroFallback],
  );

  const translatedShelf = useMemo(
    () => works.filter(isTranslated).sort(byLatestUpdate).slice(0, SHELF_SIZE),
    [works],
  );

  const canvasShelf = useMemo(
    () => works.filter((w) => w.origin === 'original').sort(byLatestUpdate).slice(0, SHELF_SIZE),
    [works],
  );

  const weeklyBest = useMemo(
    () => [...works].sort((a, b) => b.rank_weekly - a.rank_weekly || b.views - a.views).slice(0, RAIL_SIZE),
    [works],
  );

  const weeklyLoved = useMemo(
    () => [...works].sort((a, b) => b.rating_count - a.rating_count || b.score - a.score).slice(0, RAIL_SIZE),
    [works],
  );

  const weeklyBookmarks = useMemo(
    () => [...works].sort((a, b) => b.bookmark_count - a.bookmark_count || b.views - a.views).slice(0, RAIL_SIZE),
    [works],
  );

  const rankWeekly = useMemo(
    () => [...works].sort((a, b) => b.rank_weekly - a.rank_weekly).slice(0, 5),
    [works],
  );
  const rankMonthly = useMemo(
    () => [...works].sort((a, b) => b.rank_monthly - a.rank_monthly).slice(0, 5),
    [works],
  );
  const rankAll = useMemo(
    () => [...works].sort((a, b) => b.rank_daily - a.rank_daily || b.views - a.views).slice(0, 5),
    [works],
  );

  const fallbackUpdates = useMemo(() => {
    const byId = new Map(updates.map((row) => [row.work.id, row]));
    const sorted = [...works].sort(byLatestUpdate).slice(0, UPDATES_POOL);
    if (sorted.length === 0) return updates.slice(0, UPDATES_POOL);
    return sorted.map((work) => byId.get(work.id) ?? { work, episodes: [] as SeriesUpdate['episodes'] });
  }, [updates, works]);

  return (
    <div className="home clean-home home-v7">
      <div className="hv7-wrap">
        <HeroAccordion items={heroItems} loading={loading} />
        <header className="hv7-intro">
          <h1>อ่านคอมิกและนิยายออนไลน์บน Stock Comic</h1>
          <p>สำรวจผลงานจากครีเอเตอร์ เลือกเรื่องตามหมวดหมู่ และติดตามตอนที่อยากอ่าน</p>
        </header>
        <DualTrackSplitShelf
          translated={translatedShelf}
          canvas={canvasShelf}
          loading={loading}
        />
        <div className="hv7-main-grid">
          <div className="hv7-main-col">
            <LatestUpdatesSection
              updates={fallbackUpdates}
              loading={updatesLoading && loading}
            />
          </div>
          <aside className="hv7-side">
            <ContinueReadingCard user={Boolean(user)} items={continueItems} />
            <PopularityRankingCard
              weekly={rankWeekly}
              monthly={rankMonthly}
              all={rankAll}
              loading={loading}
            />
          </aside>
        </div>
        <WeeklyCuratedTabs
          best={weeklyBest}
          loved={weeklyLoved}
          bookmarks={weeklyBookmarks}
          loading={loading}
        />
      </div>
      <SiteFooter />
    </div>
  );
}

async function buildContinue(works: Work[], history: ReadingProgress[]): Promise<ContinueItem[]> {
  const byId = new Map(works.map((w) => [w.id, w]));
  const out: ContinueItem[] = [];
  for (const h of history) {
    const work = byId.get(h.work_id);
    if (!work) continue;
    try {
      const chapter = await api.getChapter(h.chapter_id);
      const pct = Math.max(4, Math.min(96, Math.round((h.position || 0.1) * 100)));
      out.push({
        work,
        chapterId: h.chapter_id,
        chapterNumber: chapter.number,
        progressPct: pct,
      });
    } catch {
      out.push({
        work,
        chapterId: h.chapter_id,
        chapterNumber: 1,
        progressPct: Math.max(4, Math.min(96, Math.round((h.position || 0.1) * 100))),
      });
    }
  }
  return out;
}

