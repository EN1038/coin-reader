import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../lib/supabase';
import type { Category, HeroBanner, ReadingProgress, SeriesUpdate, Work } from '../lib/types';
import { RailSeriesCard, UpdateCard } from '../components/SeriesCard';
import { Cover } from '../components/CoverCard';
import { HeroCarousel } from '../components/HeroCarousel';
import { useAdultCatalog } from '../context/AdultCatalogContext';
import { useApp } from '../context/AppContext';
import { BrandMascot } from '../components/BrandAssets';
import { SiteFooter } from '../components/SiteFooter';
import {
  CategoryIcon,
  IconBook,
  IconBookmark,
  IconChevronRight,
  IconClock,
  IconCrown,
  IconFolder,
  IconHeart,
  IconStar,
  IconTrophy,
} from '../components/icons';

const RAIL_SIZE = 12;
const UPDATES_SIZE = 20;

type RankPeriod = 'weekly' | 'monthly' | 'all';

type ContinueItem = {
  work: Work;
  chapterId: string;
  chapterNumber: number;
  progressPct: number;
};

function RailZone({
  title,
  icon,
  moreTo,
  loading,
  works,
  emptyLabel,
}: {
  title: string;
  icon: ReactNode;
  moreTo: string;
  loading: boolean;
  works: Work[];
  emptyLabel: string;
}) {
  return (
    <section className="cm-section">
      <div className="sec">
        <h2>{icon}{title}</h2>
        <Link to={moreTo} className="sec-more">
          ดูทั้งหมด
          <IconChevronRight size={16} className="sec-more-ic" />
        </Link>
      </div>
      {loading ? (
        <div className="cm-rail" aria-hidden>
          {Array.from({ length: 5 }).map((_, i) => (
            <div key={i} className="cm-skel cm-rail-skel" />
          ))}
        </div>
      ) : works.length === 0 ? (
        <div className="cm-empty cm-zone-empty">
          <BrandMascot size="sm" />
          <p>{emptyLabel}</p>
        </div>
      ) : (
        <div className="cm-rail" role="list" aria-label={title}>
          {works.map((w) => (
            <div key={`${title}-${w.id}`} className="cm-rail-item" role="listitem">
              <RailSeriesCard work={w} />
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

export function HomePage() {
  const { user } = useApp();
  const { revision: adultRevision } = useAdultCatalog();
  const [works, setWorks] = useState<Work[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [banners, setBanners] = useState<HeroBanner[]>([]);
  const [continueItems, setContinueItems] = useState<ContinueItem[]>([]);
  const [updates, setUpdates] = useState<SeriesUpdate[]>([]);
  const [rankPeriod, setRankPeriod] = useState<RankPeriod>('weekly');
  const [loading, setLoading] = useState(true);
  const [updatesLoading, setUpdatesLoading] = useState(true);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    void (async () => {
      const [worksRes, catsRes, bannersRes] = await Promise.allSettled([
        api.listWorks({ kind: 'manga' }),
        api.listCategories(true),
        api.listBanners(true),
      ]);
      if (!alive) return;

      const all = worksRes.status === 'fulfilled' ? worksRes.value : [];
      setWorks(all);
      setCategories(catsRes.status === 'fulfilled' ? catsRes.value : []);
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
    api.listRecentUpdates(UPDATES_SIZE)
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

  const ranking = useMemo(() => {
    const key = rankPeriod === 'weekly' ? 'rank_weekly' : rankPeriod === 'monthly' ? 'rank_monthly' : 'rank_daily';
    return [...works].sort((a, b) => b[key] - a[key]).slice(0, 5);
  }, [works, rankPeriod]);

  const fallbackUpdates = useMemo(() => {
    if (updates.length > 0) return updates;
    return [...works]
      .sort((a, b) => +new Date(b.latest_at) - +new Date(a.latest_at))
      .slice(0, UPDATES_SIZE)
      .map((work) => ({ work, episodes: [] as SeriesUpdate['episodes'] }));
  }, [updates, works]);

  return (
    <div className="home clean-home">
      <HeroCarousel banners={banners} />

      {categories.length > 0 && (
        <section className="cm-section" aria-label="หมวดหมู่ยอดนิยม">
          <div className="sec">
            <h2><IconFolder size={20} className="sec-ic" />หมวดหมู่ยอดนิยม</h2>
            <Link to="/discover" className="sec-more">ดูทั้งหมด<IconChevronRight size={16} className="sec-more-ic" /></Link>
          </div>
          <div className="cm-chips">
            {categories.map((cat) => (
              <Link
                key={cat.id}
                to={`/discover?category=${encodeURIComponent(cat.name)}`}
                className="cm-chip"
              >
                <CategoryIcon name={cat.icon_key} size={15} className="cm-chip-ic" />
                {cat.name}
              </Link>
            ))}
          </div>
        </section>
      )}

      <div className="cm-layout">
        <div className="cm-main">
          <RailZone
            title="ขายดี ประจำสัปดาห์"
            icon={<IconTrophy size={20} className="sec-ic" />}
            moreTo="/ranking?tab=weekly"
            loading={loading}
            works={weeklyBest}
            emptyLabel="ยังไม่มีอันดับขายดีสัปดาห์นี้"
          />

          <RailZone
            title="ผู้คนชื่นชอบ ประจำสัปดาห์"
            icon={<IconHeart size={20} className="sec-ic" />}
            moreTo="/discover?sort=rating"
            loading={loading}
            works={weeklyLoved}
            emptyLabel="ยังไม่มีคะแนนชื่นชอบ"
          />

          <RailZone
            title="บุ๊คมาร์ค ประจำสัปดาห์"
            icon={<IconBookmark size={20} className="sec-ic" />}
            moreTo="/discover"
            loading={loading}
            works={weeklyBookmarks}
            emptyLabel="ยังไม่มีบุ๊คมาร์ค"
          />

          <section className="cm-section">
            <div className="sec">
              <h2><IconClock size={20} className="sec-ic" />อัปเดตตอนล่าสุด</h2>
              <Link to="/discover?sort=updated" className="sec-more btn btn-primary btn-sm cm-sec-all">
                แสดงทั้งหมด
              </Link>
            </div>
            {updatesLoading && loading ? (
              <div className="cm-update-grid">
                {Array.from({ length: 4 }).map((_, i) => (
                  <div key={i} className="cm-skel cm-update-skel" aria-hidden />
                ))}
              </div>
            ) : fallbackUpdates.length === 0 ? (
              <div className="cm-empty cm-zone-empty">
                <BrandMascot size="sm" />
                <p>ยังไม่มีตอนอัปเดต</p>
              </div>
            ) : (
              <div className="cm-update-grid">
                {fallbackUpdates.map((row) => (
                  <UpdateCard key={row.work.id} work={row.work} episodes={row.episodes.slice(0, 3)} />
                ))}
              </div>
            )}
          </section>
        </div>

        <aside className="cm-side">
          <section className="cm-panel">
            <div className="cm-panel-head">
              <h2><IconBook size={18} className="sec-ic" />อ่านต่อจากที่ค้างไว้</h2>
              {user && <Link to="/library?tab=history" className="sec-more">ทั้งหมด<IconChevronRight size={16} className="sec-more-ic" /></Link>}
            </div>
            {!user ? (
              <div className="cm-empty">
                <BrandMascot size="sm" />
                <p>เข้าสู่ระบบเพื่อบันทึกความคืบหน้า</p>
                <Link to="/auth/login" className="btn btn-primary btn-sm">เข้าสู่ระบบ</Link>
              </div>
            ) : continueItems.length === 0 ? (
              <div className="cm-empty">
                <BrandMascot size="sm" />
                <p>ยังไม่มีประวัติการอ่าน</p>
                <Link to="/discover" className="btn btn-ghost btn-sm">เริ่มเลือกเรื่อง</Link>
              </div>
            ) : (
              <ul className="cm-continue-list">
                {continueItems.map((item) => (
                  <li key={item.work.id}>
                    <Link
                      to={`/read/${item.work.kind}/${item.work.id}/${item.chapterId}`}
                      className="cm-continue-row"
                    >
                      <span className="cm-continue-cover"><Cover work={item.work} /></span>
                      <span className="cm-continue-copy">
                        <strong>{item.work.title}</strong>
                        <small>ตอนที่ {item.chapterNumber}</small>
                        <span className="cm-progress" aria-label={`ความคืบหน้า ${item.progressPct}%`}>
                          <span style={{ width: `${item.progressPct}%` }} />
                        </span>
                      </span>
                      <span className="btn btn-primary btn-sm">อ่านต่อ</span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="cm-panel cm-rank-panel">
            <div className="cm-panel-head">
              <h2><IconCrown size={18} className="sec-ic" />อันดับยอดนิยม</h2>
              <Link to="/ranking" className="sec-more">ทั้งหมด<IconChevronRight size={16} className="sec-more-ic" /></Link>
            </div>
            <div className="cm-rank-tabs" role="tablist" aria-label="ช่วงอันดับ">
              {(
                [
                  ['weekly', 'รายสัปดาห์'],
                  ['monthly', 'รายเดือน'],
                  ['all', 'ทั้งหมด'],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  role="tab"
                  aria-selected={rankPeriod === key}
                  className={rankPeriod === key ? 'on' : undefined}
                  onClick={() => setRankPeriod(key)}
                >
                  {label}
                </button>
              ))}
            </div>
            <ol className="cm-rank-list">
              {ranking.map((w, i) => {
                const rank = i + 1;
                return (
                  <li key={w.id}>
                    <Link to={`/works/${w.slug}`}>
                      <span className={`cm-rank-no${rank <= 3 ? ' is-top' : ''}`} aria-label={`อันดับ ${rank}`}>
                        {rank}
                      </span>
                      <span className="cm-rank-thumb"><Cover work={w} /></span>
                      <span className="cm-rank-copy">
                        <strong>{w.title}</strong>
                        <small className="meta-inline">
                          <IconStar size={12} className="ic-star" /> {w.score.toFixed(1)} · {w.chapter_count} ตอน
                        </small>
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ol>
          </section>
        </aside>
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
