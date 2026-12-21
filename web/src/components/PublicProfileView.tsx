import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { api } from '../lib/supabase';
import type { Author, Work } from '../lib/types';
import {
  IconBack,
  IconBook,
  IconCalendar,
  IconExternalLink,
  IconFacebook,
  IconChat,
  IconHome,
  IconTrend,
  IconTrophy,
  IconUserPlus,
} from './icons';
import { ProfilePostFeed } from './ProfilePostFeed';
import { Cover } from './CoverCard';
import { CategoryPills } from './CategoryPills';
import { RailSeriesCard, SeriesCard } from './SeriesCard';
import { SearchInput } from './TextInput';
import { UserAvatar } from './UserAvatar';
import { toast } from './Toast';
import { useApp } from '../context/AppContext';
import { formatCount } from '../lib/format';
import { PageLoading } from './PageLoading';
import { CreatorFanRewardsPanel } from './CreatorFanRewardsPanel';
import { TWILIGHT_COLLECTION_HIDDEN } from '../lib/hiddenFeatures';
import { notifyError, notifyCode } from '../lib/errors';

type TabId = 'home' | 'posts' | 'works';

function pageUrlLabel(raw: string): string {
  try {
    const u = new URL(raw);
    const host = u.hostname.replace(/^www\./, '');
    const path = u.pathname.replace(/\/$/, '');
    const short = path && path !== '/' ? `${host}${path}` : host;
    return short.length > 36 ? `${short.slice(0, 34)}…` : short;
  } catch {
    return raw.length > 36 ? `${raw.slice(0, 34)}…` : raw;
  }
}

/** Rank only within this creator's works (not platform-wide). */
function rankOwnerWorks(
  ownerWorks: Work[],
  mode: 'views' | 'weekly' | 'monthly',
  limit = 5,
): Work[] {
  const msDay = 86_400_000;
  const now = Date.now();
  const windowMs = mode === 'weekly' ? 7 * msDay : mode === 'monthly' ? 30 * msDay : 0;

  return ownerWorks
    .slice()
    .sort((a, b) => {
      if (mode === 'views') {
        if (b.views !== a.views) return b.views - a.views;
        if (b.score !== a.score) return b.score - a.score;
        return b.latest_at.localeCompare(a.latest_at);
      }
      const aRecent = now - new Date(a.latest_at).getTime() <= windowMs ? 1 : 0;
      const bRecent = now - new Date(b.latest_at).getTime() <= windowMs ? 1 : 0;
      if (bRecent !== aRecent) return bRecent - aRecent;
      if (b.views !== a.views) return b.views - a.views;
      return b.latest_at.localeCompare(a.latest_at);
    })
    .slice(0, limit);
}

export type PublicProfileHeader = {
  displayName: string;
  handle: string;
  bio?: string | null;
  avatarUrl?: string | null;
  bannerUrl?: string | null;
};

/**
 * One public profile shell for readers and Creators.
 * When `authorId` is set, loads works/follow/stats; otherwise shows the same layout empty.
 */
export function PublicProfileView({
  header,
  authorId,
  profileId,
  backTo,
}: {
  header: PublicProfileHeader;
  authorId?: string | null;
  /** Account id that owns this public page and its posts */
  profileId?: string | null;
  /** Prefer a path; falls back to history back */
  backTo?: string;
}) {
  const nav = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { user } = useApp();
  const [author, setAuthor] = useState<Author | null>(null);
  const [works, setWorks] = useState<Work[]>([]);
  const [loading, setLoading] = useState(Boolean(authorId));
  const [busy, setBusy] = useState(false);
  const [isOwner, setIsOwner] = useState(false);
  const tabParam = searchParams.get('tab');
  const [tab, setTabState] = useState<TabId>(tabParam === 'posts' || tabParam === 'works' ? tabParam : 'home');
  const focusPostId = searchParams.get('post');
  const [category, setCategory] = useState<string>('all');
  const [workQuery, setWorkQuery] = useState('');
  const [purchaseByWork, setPurchaseByWork] = useState<Map<string, number>>(() => new Map());

  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (!authorId) {
        setAuthor(null);
        setWorks([]);
        setLoading(false);
        return;
      }
      setLoading(true);
      let a: Author | null = null;
      try {
        if (api.getAuthorPublic) a = await api.getAuthorPublic(authorId);
      } catch {
        a = null;
      }
      if (!a) {
        const all = await api.listWorks({}).catch(() => [] as Work[]);
        const sample = all.find((w) => w.author_id === authorId);
        if (sample) {
          a = {
            id: sample.author_id,
            display_name: sample.author_name,
            avatar_url: sample.author_avatar_url ?? null,
            follower_count: 0,
            following: false,
          };
        }
      }
      if (cancelled) return;
      if (!a) {
        setAuthor(null);
        setWorks([]);
        setLoading(false);
        return;
      }
      setAuthor(a);
      const list = (await api.listWorks({}).catch(() => [] as Work[])).filter((w) => w.author_id === a!.id);
      if (!cancelled) {
        setWorks(list);
        setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [authorId]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (!user || !author) {
        setIsOwner(false);
        return;
      }
      try {
        const mine = await api.getMyAuthor();
        if (!cancelled) setIsOwner(Boolean(mine && mine.status === 'approved' && mine.id === author.id));
      } catch {
        if (!cancelled) setIsOwner(false);
      }
    })();
    return () => { cancelled = true; };
  }, [user, author]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (!isOwner || !api.writerSalesHistory) {
        if (!cancelled) setPurchaseByWork(new Map());
        return;
      }
      try {
        const sales = await api.writerSalesHistory({ limit: 500 });
        const map = new Map<string, number>();
        for (const s of sales) {
          map.set(s.work_id, (map.get(s.work_id) ?? 0) + 1);
        }
        if (!cancelled) setPurchaseByWork(map);
      } catch {
        if (!cancelled) setPurchaseByWork(new Map());
      }
    })();
    return () => { cancelled = true; };
  }, [isOwner]);

  const categories = useMemo(() => {
    const map = new Map<string, number>();
    for (const w of works) {
      const name = (w.category || '').trim() || 'ทั่วไป';
      map.set(name, (map.get(name) ?? 0) + 1);
    }
    return [...map.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'th'))
      .map(([name, count]) => ({ name, count }));
  }, [works]);

  const filteredWorks = useMemo(() => {
    const needle = workQuery.trim().toLowerCase();
    return works.filter((w) => {
      if (category !== 'all' && ((w.category || '').trim() || 'ทั่วไป') !== category) return false;
      if (!needle) return true;
      const hay = [w.title, w.category, ...(w.tags || [])].join(' ').toLowerCase();
      return hay.includes(needle);
    });
  }, [works, category, workQuery]);

  const featured = useMemo(() => rankOwnerWorks(works, 'views', 12), [works]);
  const weekly = useMemo(() => rankOwnerWorks(works, 'weekly', 5), [works]);
  const monthly = useMemo(() => rankOwnerWorks(works, 'monthly', 5), [works]);
  const allTime = useMemo(() => rankOwnerWorks(works, 'views', 5), [works]);
  const totalViews = useMemo(() => works.reduce((n, w) => n + (w.views || 0), 0), [works]);

  async function toggleFollow() {
    if (!author) return;
    if (!user) {
      nav(`/auth/login?next=${encodeURIComponent(window.location.pathname + window.location.search)}`);
      return;
    }
    if (!api.followAuthor) {
      notifyCode('SYS-015');
      return;
    }
    setBusy(true);
    try {
      const r = await api.followAuthor(author.id);
      setAuthor({ ...author, following: r.following, follower_count: r.follower_count });
      toast.ok(r.following ? 'ติดตามแล้ว' : 'เลิกติดตามแล้ว');
    } catch (e) {
      notifyError(e);
    } finally {
      setBusy(false);
    }
  }

  function setTab(next: TabId) {
    setTabState(next);
    const params = new URLSearchParams(searchParams);
    if (next === 'home') params.delete('tab');
    else params.set('tab', next);
    if (next !== 'posts') params.delete('post');
    setSearchParams(params, { replace: true });
  }

  function openWorksTab() {
    setTab('works');
    setCategory('all');
  }

  useEffect(() => {
    if (tabParam === 'posts' || tabParam === 'works') setTabState(tabParam);
    else if (!tabParam) setTabState('home');
  }, [tabParam]);

  const bannerUrl = (header.bannerUrl?.trim() || author?.banner_url?.trim() || '');
  const avatarUrl = header.avatarUrl ?? author?.avatar_url ?? null;
  const bio = (header.bio?.trim() || author?.bio?.trim() || '');
  const portfolioUrl = author?.portfolio_url?.trim() || '';
  const isFacebook = /facebook\.com|fb\.com|fb\.me/i.test(portfolioUrl);
  const followers = author?.follower_count ?? 0;
  const atHandle = header.handle.startsWith('@') ? header.handle : `@${header.handle}`;

  if (loading) {
    return (
      <div className="author-page">
        <PageLoading variant="full" label="กำลังโหลดโปรไฟล์…" />
      </div>
    );
  }

  return (
    <div className="author-page">
      <div
        className={`author-banner${bannerUrl ? ' has-image' : ''}`}
        style={bannerUrl ? { ['--author-banner' as string]: `url(${JSON.stringify(bannerUrl)})` } : undefined}
      >
        {backTo ? (
          <Link className="icon-btn author-page-back" to={backTo} aria-label="กลับ">
            <IconBack size={20} />
          </Link>
        ) : (
          <button type="button" className="icon-btn author-page-back" onClick={() => nav(-1)} aria-label="กลับ">
            <IconBack size={20} />
          </button>
        )}
      </div>

      <div className="author-page-frame author-profile-head">
        <div className="author-identity">
          <div className="author-av-slot">
            <UserAvatar name={header.displayName} src={avatarUrl} className="author-page-av" size={112} />
          </div>

          <div className="author-profile-main">
            <div className="author-name-row">
              <h1 className="author-page-name">{header.displayName}</h1>
              {portfolioUrl ? (
                <a
                  href={portfolioUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="author-social-pill"
                  title={portfolioUrl}
                  aria-label={isFacebook ? 'Facebook' : pageUrlLabel(portfolioUrl)}
                >
                  {isFacebook ? <IconFacebook size={16} /> : <IconExternalLink size={14} />}
                </a>
              ) : null}
            </div>
            <span className="author-handle">{atHandle}</span>
            {bio ? <p className="author-page-bio">{bio}</p> : <p className="author-page-bio">นักอ่านบน Stock Comic</p>}
          </div>

          <div className="author-profile-aside">
            {author && !isOwner ? (
              <div className="author-profile-actions">
                <button
                  type="button"
                  className={`author-btn-follow${author.following ? ' is-following' : ''}`}
                  disabled={busy}
                  onClick={() => { void toggleFollow(); }}
                >
                  {!author.following && <IconUserPlus size={15} />}
                  <span>{author.following ? 'ติดตามแล้ว' : '+ ติดตาม'}</span>
                </button>
              </div>
            ) : null}

            <div className="author-page-stats" aria-label="สถิติ">
              <button type="button" className="author-stat" onClick={openWorksTab}>
                <b>{works.length.toLocaleString('th-TH')}</b>
                <span>ผลงาน</span>
              </button>
              <div className="author-stat">
                <b>{formatCount(totalViews)}</b>
                <span>ยอดอ่านรวม</span>
              </div>
              <div className="author-stat">
                <b>{formatCount(followers)}</b>
                <span>ผู้ติดตาม</span>
              </div>
            </div>
          </div>
        </div>

        <nav className="author-tabs" aria-label="เมนูโปรไฟล์">
          <button type="button" className={tab === 'home' ? 'on' : undefined} onClick={() => setTab('home')}>
            <IconHome size={16} aria-hidden />
            <span>หน้าแรก</span>
          </button>
          {profileId ? (
            <button type="button" className={tab === 'posts' ? 'on' : undefined} onClick={() => setTab('posts')}>
              <IconChat size={16} aria-hidden />
              <span>โพสต์</span>
            </button>
          ) : null}
          <button type="button" className={tab === 'works' ? 'on' : undefined} onClick={openWorksTab}>
            <IconBook size={16} aria-hidden />
            <span>ผลงาน</span>
            {works.length > 0 ? <span className="author-tab-count">{works.length}</span> : null}
          </button>
        </nav>
      </div>

      <div className="author-page-body">
        <div className="author-page-frame">
          {tab === 'home' ? (
            <>
              {profileId ? (
                <ProfilePostFeed
                  profileId={profileId}
                  profileName={header.displayName}
                  profileAvatar={avatarUrl}
                  preview
                  focusPostId={focusPostId}
                  onSeeAll={() => setTab('posts')}
                />
              ) : null}
              {works.length === 0 ? (
              <p className="author-page-works-empty">ยังไม่มีผลงานที่เผยแพร่</p>
            ) : (
              <>
                <section className="cm-section author-sec">
                  <div className="sec author-sec-head">
                    <h2><IconTrend size={18} className="sec-ic" aria-hidden />ผลงานมาแรง</h2>
                  </div>
                  <div className="cm-rail" role="list" aria-label="ผลงานมาแรง">
                    {featured.map((w) => (
                      <div key={w.id} className="cm-rail-item" role="listitem">
                        <RailSeriesCard work={w} />
                      </div>
                    ))}
                  </div>
                </section>

                {!TWILIGHT_COLLECTION_HIDDEN && author ? (
                  <CreatorFanRewardsPanel mode="author" authorId={author.id} />
                ) : null}

                <section className="cm-section author-sec">
                  <div className="sec author-sec-head">
                    <h2><IconTrophy size={18} className="sec-ic" aria-hidden />อันดับผลงานขายดี</h2>
                  </div>
                  <div className="author-rank-cols">
                    {([
                      ['สัปดาห์นี้', weekly],
                      ['เดือนนี้', monthly],
                      ['ตลอดกาล', allTime],
                    ] as const).map(([label, rows]) => (
                      <div key={label} className="cm-panel cm-rank-panel author-rank-col">
                        <h3 className="author-rank-col-head">
                          <IconCalendar size={16} className="author-rank-col-ic" aria-hidden />
                          <span>{label}</span>
                        </h3>
                        <ol className="cm-rank-list">
                          {rows.map((w, i) => {
                            const rank = i + 1;
                            const buys = purchaseByWork.get(w.id) ?? 0;
                            return (
                              <li key={w.id}>
                                <Link to={`/works/${w.slug}`} className="author-rank-link">
                                  <span className={`cm-rank-no${rank <= 3 ? ' is-top' : ''}`} aria-label={`อันดับ ${rank}`}>
                                    {rank}
                                  </span>
                                  <span className="cm-rank-thumb"><Cover work={w} /></span>
                                  <span className="cm-rank-copy author-rank-meta-stack">
                                    <strong>{w.title}</strong>
                                    <CategoryPills category={w.category} rating={w.rating} />
                                    <span>{formatCount(w.views)} ยอดอ่าน</span>
                                    <span>{formatCount(buys)} ยอดคนซื้ออ่านตอน</span>
                                  </span>
                                </Link>
                              </li>
                            );
                          })}
                        </ol>
                      </div>
                    ))}
                  </div>
                </section>
              </>
            )}
            </>
          ) : null}

          {tab === 'posts' && profileId ? (
            <ProfilePostFeed
              profileId={profileId}
              profileName={header.displayName}
              profileAvatar={avatarUrl}
              focusPostId={focusPostId}
            />
          ) : null}

          {tab === 'works' ? (
            <section className="author-sec">
              <div className="author-sec-head">
                <h2>ผลงาน</h2>
                <span className="muted">{filteredWorks.length} เรื่อง</span>
              </div>

              <div className="author-works-toolbar">
                <SearchInput
                  value={workQuery}
                  onChange={(e) => setWorkQuery(e.target.value)}
                  placeholder="ค้นหาชื่อเรื่อง หมวด หรือแท็ก…"
                  aria-label="ค้นหาผลงาน"
                />
              </div>

              {categories.length > 0 ? (
                <div className="chips author-cat-chips" role="tablist" aria-label="หมวดหมู่">
                  <button type="button" className={category === 'all' ? 'on' : undefined} onClick={() => setCategory('all')}>
                    ทั้งหมด ({works.length})
                  </button>
                  {categories.map((c) => (
                    <button
                      key={c.name}
                      type="button"
                      className={category === c.name ? 'on' : undefined}
                      onClick={() => setCategory(c.name)}
                    >
                      {c.name} ({c.count})
                    </button>
                  ))}
                </div>
              ) : null}

              {filteredWorks.length > 0 ? (
                <div className="cm-grid author-works-cm">
                  {filteredWorks.map((w) => <SeriesCard key={w.id} work={w} />)}
                </div>
              ) : (
                <p className="author-page-works-empty">
                  {works.length === 0
                    ? 'ยังไม่มีผลงานที่เผยแพร่'
                    : workQuery.trim()
                      ? 'ไม่พบผลงานที่ตรงกับการค้นหา'
                      : category !== 'all'
                        ? `ไม่มีผลงานในหมวด «${category}»`
                        : 'ไม่พบผลงาน'}
                </p>
              )}
            </section>
          ) : null}
        </div>
      </div>
    </div>
  );
}
