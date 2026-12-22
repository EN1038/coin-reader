import { useItemSeo } from '../lib/clientSeo';
import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api } from '../lib/supabase';
import type { Author, Chapter, Work } from '../lib/types';
import { isCode, notifyError, notifyCode, toAppError } from '../lib/errors';
import { useApp } from '../context/AppContext';
import { CommentThread } from '../components/CommentThread';
import { Cover } from '../components/CoverCard';
import { CoverBadges, MangaPosterCard } from '../components/SeriesCard';
import { ImageLightbox } from '../components/ImageLightbox';
import { UnlockSheet } from '../components/UnlockSheet';
import { toast } from '../components/Toast';
import { UserAvatar } from '../components/UserAvatar';
import { episodeState, isFreeEpisode } from '../lib/access';
import { formatCount, kindLabel, relativeTime, statusLabel } from '../lib/format';
import { contentStatusLabel } from '../lib/mock/store';
import { sanitizeRichHtml } from '../lib/richText';
import {
  IconBook,
  IconBookmark,
  IconCalendar,
  IconChevronRight,
  IconEye,
  IconFlag,
  IconGlobe,
  IconInfo,
  IconShelf,
  IconStar,
  IconThumbsUp,
  IconUserPlus,
} from '../components/icons';
import { CoinAmount } from '../components/CoinAmount';
import { PageLoading } from '../components/PageLoading';
import { Portal } from '../components/Portal';
import { CreatorFanRewardsPanel } from '../components/CreatorFanRewardsPanel';
import { useWorkAccessGate, WorkAccessGatePanel } from '../components/WorkAccessGate';
import { TWILIGHT_COLLECTION_HIDDEN } from '../lib/hiddenFeatures';
import { categoryLooksAdult, workIsAdult } from '../lib/adultCatalog';
import { ageRatingLabel, workAgeRating } from '../lib/ageRating';
const TIP_AMOUNTS = [5, 10, 20, 50];
type DetailTab = 'chapters' | 'reviews';

export function SeriesPage() {
  const { slug } = useParams();
  const nav = useNavigate();
  const { user, setBalance, refresh, gold, freeGold } = useApp();
  const [work, setWork] = useState<Work | null>(null);
  const [chapters, setChapters] = useState<Chapter[]>([]);
  const [related, setRelated] = useState<Work[]>([]);
  const [commentCount, setCommentCount] = useState(0);
  const [purchased, setPurchased] = useState<Record<string, boolean>>({});
  const [inShelf, setInShelf] = useState(false);
  const [tab, setTab] = useState<DetailTab>('chapters');
  const [sheet, setSheet] = useState<{ chapter?: Chapter; work?: boolean; insufficient?: boolean } | null>(null);
  const [tipOpen, setTipOpen] = useState(false);
  const [coverZoom, setCoverZoom] = useState<string | null>(null);
  const [tipAmount, setTipAmount] = useState(10);
  const [mine, setMine] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [followBusy, setFollowBusy] = useState(false);
  const [creator, setCreator] = useState<Author | null>(null);
  const [error, setError] = useState('');
  const seoWork = work && (work.slug === slug || work.id === slug) ? work : null;
  const hideWork = Boolean(seoWork && (seoWork.rating === '18+' || seoWork.age_rating === '18' || seoWork.category?.trim() === '18+' || seoWork.tags?.some((tag) => tag.trim() === '18+')
    || (seoWork.country_access_mode && seoWork.country_access_mode !== 'none')));
  useItemSeo(seoWork && !hideWork ? '/works/' + encodeURIComponent(seoWork.slug) : undefined,
    seoWork && !hideWork ? seoWork.title : undefined,
    seoWork && !hideWork ? seoWork.synopsis : undefined, hideWork || Boolean(error && !seoWork));


  useEffect(() => {
    if (!tipOpen) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, [tipOpen]);

  async function load(nextSlug: string) {
    const w = await api.getWorkBySlug(nextSlug);
    setWork(w);
    // Count a visit to the work itself, including works without a readable chapter.
    // Count at most once per work per tab every 30 minutes, including reloads.
    const viewKey = `stockcomic:work-view:${w.id}`;
    let shouldRecordView = true;
    try {
      const lastViewedAt = Number(sessionStorage.getItem(viewKey) ?? 0);
      shouldRecordView = Date.now() - lastViewedAt >= 30 * 60 * 1000;
      if (shouldRecordView) sessionStorage.setItem(viewKey, String(Date.now()));
    } catch {
      // Storage may be unavailable in private browsing; the page still works.
    }
    if (shouldRecordView && api.recordWorkView) {
      void api.recordWorkView(w.id).then((views) => {
        setWork((current) => current?.id === w.id ? { ...current, views } : current);
      }).catch(() => {
        try { sessionStorage.removeItem(viewKey); } catch { /* storage unavailable */ }
      });
    }
    const chs = await api.listChapters(w.id);
    setChapters(chs);
    const shelf = user ? await api.inBookshelf(w.id) : false;
    setInShelf(shelf);
    const map: Record<string, boolean> = {};
    await Promise.all(chs.map(async (c) => {
      const readable = await api.isChapterUnlocked(c.id);
      const followOpen = !!c.follow_free && shelf;
      map[c.id] = readable && !isFreeEpisode(w, c) && !followOpen;
    }));
    setPurchased(map);
    setMine(await api.myRating(w.id));
    try {
      setCommentCount((await api.listWorkComments(w.id)).length);
    } catch {
      setCommentCount(0);
    }
    if (api.getAuthorPublic) {
      try {
        setCreator(await api.getAuthorPublic(w.author_id));
      } catch {
        setCreator({
          id: w.author_id,
          display_name: w.author_name,
          avatar_url: w.author_avatar_url ?? null,
          following: false,
          follower_count: 0,
        });
      }
    } else {
      setCreator({
        id: w.author_id,
        display_name: w.author_name,
        avatar_url: w.author_avatar_url ?? null,
        following: false,
        follower_count: 0,
      });
    }
    const all = await api.listWorks({ kind: 'manga' });
    const sameCat = all.filter((x) => x.id !== w.id && x.category === w.category);
    const others = all.filter((x) => x.id !== w.id && x.category !== w.category);
    setRelated([...sameCat, ...others].slice(0, 8));
  }

  useEffect(() => {
    if (!slug) return;
    setError('');
    load(slug).catch((e) => {
      // หน้าเต็มจอ (inline) ใช้ข้อความจาก catalog + รหัส เหมือน toast
      setError(toAppError(e, { scope: 'series' }).display);
    });
  }, [slug, user]);

  const latestChapters = useMemo(
    () => [...chapters].sort((a, b) => b.number - a.number).slice(0, 5),
    [chapters],
  );
  const firstChapter = useMemo(
    () => [...chapters].sort((a, b) => a.number - b.number)[0],
    [chapters],
  );

  function readPath(c: Chapter) {
    if (!work) return '/';
    return work.kind === 'manga' ? `/read/manga/${work.id}/${c.id}` : `/read/novel/${work.id}/${c.id}`;
  }

  const { canAccess, gate: accessGate } = useWorkAccessGate(work);

  function openChapter(c: Chapter) {
    if (!work) return;
    if (!canAccess) {
      notifyCode('PERM-009');
      return;
    }
    const state = episodeState(work, c, { unlocked: purchased[c.id], following: inShelf });
    if (state === 'free' || state === 'unlocked') {
      nav(readPath(c));
      return;
    }
    if (!user) {
      nav(`/auth/login?next=/works/${work.slug}`);
      return;
    }
    setSheet({ chapter: c });
  }

  async function confirmUnlock() {
    if (!work || !sheet) return;
    setBusy(true);
    try {
      if (sheet.work && work.price_full_work != null) {
        const r = await api.unlockChapter({ work_id: work.id, expected_price: work.price_full_work });
        setBalance(r.balance);
        const map: Record<string, boolean> = {};
        chapters.forEach((c) => { map[c.id] = true; });
        setPurchased(map);
        setSheet(null);
      } else if (sheet.chapter) {
        const c = sheet.chapter;
        try {
          const r = await api.unlockChapter({ chapter_id: c.id, expected_price: c.coin_price });
          setBalance(r.balance);
          setPurchased((m) => ({ ...m, [c.id]: true }));
          setSheet(null);
          nav(readPath(c));
        } catch (e) {
          if (isCode(e, 'PAY-001')) {
            setSheet({ chapter: c, insufficient: true });
            return;
          }
          throw e;
        }
      }
      await refresh();
    } catch (e) {
      notifyError(e);
    } finally {
      setBusy(false);
    }
  }

  async function toggleShelf() {
    if (!work) return;
    if (!user) { nav(`/auth/login?next=/works/${work.slug}`); return; }
    const on = await api.toggleBookshelf(work.id);
    setInShelf(on);
    toast.ok(on ? 'บันทึกแล้ว' : 'เอาออกจากคลังแล้ว');
  }

  async function toggleFollowCreator() {
    if (!work || !creator) return;
    if (!user) {
      nav(`/auth/login?next=/works/${work.slug}`);
      return;
    }
    if (!api.followAuthor) {
      notifyCode('SYS-015');
      return;
    }
    setFollowBusy(true);
    try {
      const r = await api.followAuthor(creator.id);
      setCreator({ ...creator, following: r.following, follower_count: r.follower_count });
      toast.ok(r.following ? 'ติดตามแล้ว' : 'เลิกติดตามแล้ว');
    } catch (e) {
      notifyError(e);
    } finally {
      setFollowBusy(false);
    }
  }

  async function rate(stars: number) {
    if (!work) return;
    if (!user) { nav(`/auth/login?next=/works/${work.slug}`); return; }
    const r = await api.rateWork(work.id, stars);
    setMine(r.mine);
    setWork({ ...work, score: r.score, rating_count: r.rating_count });
  }

  async function sendTip() {
    if (!work) return;
    if (!user) { nav(`/auth/login?next=/works/${work.slug}`); return; }
    setBusy(true);
    try {
      const r = await api.tipWriter(work.id, tipAmount);
      setBalance(r.balance);
      setTipOpen(false);
      toast.ok(`สนับสนุน ${work.author_name} ${tipAmount} Gold แล้ว`);
      await refresh();
    } catch (e) {
      if (isCode(e, 'PAY-001')) {
        notifyCode('PAY-001');
      } else notifyError(e);
    } finally {
      setBusy(false);
    }
  }

  if (error && !work) {
    return <div className="pad center"><p>{error}</p><Link to="/">กลับหน้าแรก</Link></div>;
  }
  if (!work) return <PageLoading label="กำลังโหลดเรื่อง…" />;

  const latest = latestChapters[0] ?? chapters[chapters.length - 1];
  const continueChapter = [...chapters].reverse().find((c) => {
    const s = episodeState(work, c, { unlocked: purchased[c.id], following: inShelf });
    return s !== 'locked' && s !== 'follow';
  }) ?? chapters[0];
  const startChapter = continueChapter ?? firstChapter;
  const scorePct = Math.round((Math.min(5, Math.max(0, work.score)) / 5) * 1000) / 10;
  const updatedLabel = work.latest_at
    ? new Date(work.latest_at).toLocaleDateString('th-TH', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
      })
    : null;
  const hasRichSynopsis = /<[a-z][\s\S]*>/i.test(work.synopsis || '');
  const originLabel = work.origin === 'translation' ? 'Fan-Comic' : 'Original ต้นฉบับ';
  const price = sheet?.work ? (work.price_full_work ?? 0) : (sheet?.chapter?.coin_price ?? 0);
  const creatorName = creator?.display_name || work.author_name;
  const creatorAvatar = creator?.avatar_url ?? work.author_avatar_url;
  const creatorBanner = creator?.banner_url?.trim() || '';
  const isOwnCreator = Boolean(user && creator?.user_id && user.id === creator.user_id);
  const followingCreator = Boolean(creator?.following);
  return (
    <div className="cm-detail">
      <nav className="cm-detail-bc" aria-label="เส้นทาง">
        <Link to="/">หน้าแรก</Link>
        <IconChevronRight size={14} />
        <Link to={`/discover?category=${encodeURIComponent(work.category)}`}>{work.category}</Link>
        <IconChevronRight size={14} />
        <span>{work.title}</span>
      </nav>

      {accessGate ? (
        <WorkAccessGatePanel kind={accessGate} />
      ) : null}

      <section className="cm-detail-hero">
        <div className="cm-detail-left">
          <div className="cm-detail-cover">
            <Cover
              work={work}
              tag={<CoverBadges work={work} />}
              onOpen={(src) => setCoverZoom(src)}
              priority
            />
          </div>

          <aside className="cm-detail-engage" aria-label="สถิติและคะแนน">
            <div className="cm-detail-stats">
              <div className="cm-detail-stat">
                <IconEye size={16} />
                <strong>{formatCount(work.views)}</strong>
                <span>วิว</span>
              </div>
              <div className="cm-detail-stat">
                <IconThumbsUp size={16} />
                <strong>{formatCount(work.rating_count)}</strong>
                <span>คะแนน</span>
              </div>
              <div className="cm-detail-stat">
                <IconStar size={16} className="ic-star" />
                <strong>{work.score.toFixed(1)}</strong>
                <span>เฉลี่ย</span>
              </div>
              <div className="cm-detail-stat">
                <IconBookmark size={16} />
                <strong>{formatCount(work.bookmark_count)}</strong>
                <span>บันทึก</span>
              </div>
            </div>

            <div className="star-row star-row--card" role="group" aria-label="ให้คะแนนเรื่อง">
              {[1, 2, 3, 4, 5].map((n) => (
                <button
                  key={n}
                  type="button"
                  className={mine != null && n <= mine ? 'on' : undefined}
                  onClick={() => rate(n)}
                  aria-label={`${n} ดาว`}
                >
                  <IconStar size={22} />
                </button>
              ))}
            </div>

            <div
              className="cm-detail-score-sum"
              role="meter"
              aria-label="คะแนนเฉลี่ย"
              aria-valuemin={0}
              aria-valuemax={5}
              aria-valuenow={Number(work.score.toFixed(2))}
              aria-valuetext={`${work.score.toFixed(2)} จาก 5 (${scorePct.toFixed(0)}%)`}
            >
              <div className="cm-detail-score-sum-top">
                <strong>{work.score.toFixed(2)}</strong>
                <IconStar size={14} className="ic-star" />
                <span>{scorePct.toFixed(0)}%</span>
              </div>
              <div className="cm-detail-score-bar" aria-hidden>
                <div className="cm-detail-score-bar-fill" style={{ width: `${scorePct}%` }} />
              </div>
            </div>
            <p className="cm-detail-review-count">
              {mine != null
                ? `คุณให้ ${mine} ดาว · จาก ${work.rating_count.toLocaleString('th-TH')} คน`
                : `การให้คะแนนจาก ${work.rating_count.toLocaleString('th-TH')} คน`}
            </p>

            <button
              type="button"
              className={`btn btn-primary btn-block cm-detail-icon-btn cm-detail-bookmark-btn${inShelf ? ' on' : ''}`}
              onClick={toggleShelf}
            >
              <IconShelf size={18} />
              {inShelf ? 'บันทึกแล้ว' : 'บุ๊กมาร์ค'}
            </button>

            <div className="cm-detail-engage-links">
              <button
                type="button"
                className="cm-detail-text-link"
                onClick={() => {
                  if (!user) { nav(`/auth/login?next=/works/${work.slug}`); return; }
                  setTipOpen(true);
                }}
              >
                <IconThumbsUp size={14} />
                สนับสนุน Creator
              </button>
            </div>
          </aside>
        </div>

        <div className="cm-detail-main">
          <h1>{work.title}</h1>

          <div className="cm-detail-head-meta">
            {updatedLabel && (
              <span><IconCalendar size={14} /> {updatedLabel}</span>
            )}
            <span><IconBook size={14} /> {chapters.length} รายการตอน</span>
            <span>{statusLabel(work.status)}</span>
            {workAgeRating(work) === '18' && <span>18+</span>}
            {workAgeRating(work) === '13' && <span>ผู้ปกครองควรแนะนำ</span>}
          </div>

          <div className={`cm-detail-creator-card${creatorBanner ? ' has-banner' : ''}`}>
            {creatorBanner ? (
              <img className="cm-detail-creator-bg" src={creatorBanner} alt="" aria-hidden />
            ) : null}
            <Link
              to={creator?.user_id ? `/u/${creator.user_id}` : `/authors/${work.author_id}`}
              className="cm-detail-creator-hit"
              aria-label={`โปรไฟล์ Creator ${creatorName}`}
            />
            <div className="cm-detail-creator-main">
              <UserAvatar name={creatorName} src={creatorAvatar} size={48} />
              <span className="cm-detail-creator-meta">
                <small>Creator</small>
                <strong>{creatorName}</strong>
              </span>
            </div>
            {!isOwnCreator ? (
              <button
                type="button"
                className={`cm-detail-creator-follow${followingCreator ? ' is-following' : ''}`}
                disabled={followBusy}
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  void toggleFollowCreator();
                }}
              >
                {!followingCreator ? <IconUserPlus size={15} /> : null}
                <span>{followingCreator ? 'ติดตามแล้ว' : 'ติดตาม'}</span>
              </button>
            ) : null}
          </div>

          <div className="cm-detail-actions">
            {startChapter && (
              <button type="button" className="btn btn-primary cm-detail-icon-btn" onClick={() => openChapter(startChapter)}>
                <IconBook size={18} />
                {continueChapter && continueChapter.id !== firstChapter?.id ? 'อ่านต่อ' : 'เริ่มอ่าน'}
              </button>
            )}
            {latest && (
              <button type="button" className="btn btn-ghost cm-detail-icon-btn" onClick={() => openChapter(latest)}>
                ตอนล่าสุด · {latest.number}
              </button>
            )}
            <Link
              to={`/help/report?work=${encodeURIComponent(work.slug)}&title=${encodeURIComponent(work.title)}`}
              className="btn btn-ghost cm-detail-icon-btn"
            >
              <IconFlag size={16} />
              รายงาน
            </Link>
            {work.price_full_work != null && (
              <button
                type="button"
                className="btn btn-coin cm-detail-icon-btn"
                onClick={() => {
                  if (!user) { nav(`/auth/login?next=/works/${work.slug}`); return; }
                  setSheet({ work: true });
                }}
              >
                ซื้อทั้งเรื่อง · <CoinAmount value={work.price_full_work} currency="gold" size={14} />
              </button>
            )}
          </div>

          <div className="cm-detail-chips">
            {work.rating === '18+' && <span className="cm-detail-chip cm-detail-chip--warn">สำหรับผู้ใหญ่</span>}
            <span className="cm-detail-chip">{kindLabel(work.kind)}</span>
            <Link
              to={`/discover?category=${encodeURIComponent(work.category)}`}
              className={`cm-detail-chip${workIsAdult(work.rating) || categoryLooksAdult(work.category) ? ' cm-detail-chip--warn' : ''}`}
            >
              {work.category}
            </Link>
            {work.tags.slice(0, 5).map((t) => (
              <Link
                key={t}
                to={`/discover?q=${encodeURIComponent(t)}`}
                className={`cm-detail-chip${workIsAdult(work.rating) || categoryLooksAdult(t) ? ' cm-detail-chip--warn' : ''}`}
              >
                {t}
              </Link>
            ))}
          </div>

          <div className="cm-detail-desc">
            <h2 className="cm-detail-desc-title">
              <IconInfo size={16} />
              เรื่องย่อ
            </h2>
            <div className="cm-detail-desc-box">
              <span className="cm-detail-desc-badge">
                {`${originLabel} · ${work.author_name}`}
              </span>
              <div className="cm-detail-desc-body">
                {work.synopsis?.trim() ? (
                  hasRichSynopsis ? (
                    <div
                      className="rich-body"
                      dangerouslySetInnerHTML={{ __html: sanitizeRichHtml(work.synopsis) }}
                    />
                  ) : (
                    <p className="cm-detail-desc-note">{work.synopsis}</p>
                  )
                ) : (
                  <p className="cm-detail-desc-note muted">ยังไม่มีเรื่องย่อ</p>
                )}
              </div>
            </div>
            <ul className="cm-detail-facts">
              <li>
                <span className="cm-detail-fact-ic" aria-hidden><IconFlag size={14} /></span>
                <span>
                  เรทติ้ง:{' '}
                  {ageRatingLabel(workAgeRating(work))}
                </span>
              </li>
              <li>
                <span className="cm-detail-fact-ic" aria-hidden><IconGlobe size={14} /></span>
                <span>ที่มาของผลงาน: {originLabel} · {kindLabel(work.kind)}</span>
              </li>
              <li>
                <span className="cm-detail-fact-ic" aria-hidden><IconBook size={14} /></span>
                <span>สถานะ: {statusLabel(work.status)}</span>
              </li>
            </ul>
          </div>
        </div>
      </section>

      <div className="cm-detail-tabs" role="tablist" aria-label="ส่วนรายละเอียด">
        {(
          [
            ['chapters', `ตอนทั้งหมด (${chapters.length})`],
            ['reviews', `รีวิว / คอมเมนต์ (${commentCount})`],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={tab === key}
            className={tab === key ? 'on' : undefined}
            onClick={() => setTab(key)}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === 'chapters' && (
        <section className="cm-detail-chapters">
          <div className="cm-detail-chapters-head">
            <h2>ตอนทั้งหมด</h2>
          </div>
          <div className="cm-detail-ep-list">
            {chapters.map((c) => {
              const state = episodeState(work, c, { unlocked: purchased[c.id], following: inShelf });
              const previewStatus = c.status && c.status !== 'published' ? contentStatusLabel(c.status) : null;
              return (
                <button key={c.id} type="button" className={`cm-detail-ep ${state}`} onClick={() => openChapter(c)}>
                  <span className="ep-main">
                    <span className="ep-no">ตอนที่ {c.number}</span>
                    <span className="ep-title">{c.title}</span>
                    <span className="ep-time">
                      {previewStatus ? `ตัวอย่างแอดมิน · ${previewStatus}` : relativeTime(c.published_at)}
                    </span>
                  </span>
                  <span className="ep-state">
                    {previewStatus ? previewStatus : null}
                    {!previewStatus && state === 'free' && 'ฟรี'}
                    {!previewStatus && state === 'unlocked' && (c.follow_free && !purchased[c.id] ? 'อ่านฟรีเพราะติดตาม' : 'ปลดแล้ว')}
                    {!previewStatus && state === 'follow' && (
                      <span>ติดตามเพื่ออ่านฟรี<br />หรือ <CoinAmount value={c.coin_price} currency="gold" size={12} /></span>
                    )}
                    {!previewStatus && state === 'locked' && <CoinAmount value={c.coin_price} currency="gold" />}
                  </span>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {tab === 'reviews' && (
        <section className="cm-detail-reviews">
          <CommentThread
            workId={work.id}
            loginNext={`/works/${work.slug}`}
            onCountChange={setCommentCount}
          />
        </section>
      )}

      {/* TWILIGHT_COLLECTION_HIDDEN */}
      {!TWILIGHT_COLLECTION_HIDDEN && (
        <CreatorFanRewardsPanel mode="work" workId={work.id} />
      )}

      {related.length > 0 && (
        <section className="cm-detail-related">
          <div className="sec" style={{ paddingLeft: 0, paddingRight: 0 }}>
            <h2>แนะนำเรื่องอื่น</h2>
            <Link to={`/discover?category=${encodeURIComponent(work.category)}`} className="sec-more">
              ดูเพิ่ม <IconChevronRight size={16} className="sec-more-ic" />
            </Link>
          </div>
          <div className="cm-grid cm-detail-related-grid">
            {related.map((w) => (
              <MangaPosterCard key={w.id} work={w} />
            ))}
          </div>
        </section>
      )}

      {sheet && (
        <UnlockSheet
          title={sheet.work ? `ทั้งเรื่อง · ${work.title}` : `ตอนที่ ${sheet.chapter?.number} — ${sheet.chapter?.title}`}
          price={price}
          busy={busy}
          mode={sheet.insufficient ? 'insufficient' : sheet.work ? 'work' : 'chapter'}
          onConfirm={confirmUnlock}
          onClose={() => setSheet(null)}
        />
      )}

      <ImageLightbox
        open={Boolean(coverZoom)}
        src={coverZoom}
        alt={work.title}
        onClose={() => setCoverZoom(null)}
      />

      {tipOpen && (
        <Portal>
          <div className="sheet-bg sheet-bg--center" onClick={() => setTipOpen(false)} role="presentation">
            <div
              className="sheet sheet--dialog"
              onClick={(e) => e.stopPropagation()}
              role="dialog"
              aria-modal="true"
              aria-label={`สนับสนุน ${work.author_name}`}
            >
              <div className="handle" />
              <h2 style={{ fontSize: 18 }}>สนับสนุน {work.author_name}</h2>
              <p className="muted" style={{ fontSize: 13, margin: '8px 0 14px' }}>
                ใช้ Gold ในบัญชี · คืนไม่ได้ · Creator ได้เป็น Diamond หลังหักค่าคอม
              </p>
              {freeGold > 0 && (
                <p className="muted" style={{ fontSize: 13, margin: '-6px 0 14px' }}>
                  เหรียญฟรีใช้สนับสนุนไม่ได้ · สนับสนุนได้เฉพาะ Gold ที่เติมเอง ({Math.max(gold - freeGold, 0)} Gold)
                </p>
              )}
              <div className="tip-grid">
                {TIP_AMOUNTS.map((n) => (
                  <button key={n} type="button" className={tipAmount === n ? 'on' : undefined} onClick={() => setTipAmount(n)}>
                    <CoinAmount value={n} currency="gold" />
                  </button>
                ))}
              </div>
              <button type="button" className="btn btn-coin btn-block" disabled={busy} onClick={sendTip}>
                {busy ? 'กำลังส่ง…' : `ส่ง ${tipAmount} Gold`}
              </button>
              <button type="button" className="btn btn-ghost btn-block" style={{ marginTop: 8 }} onClick={() => setTipOpen(false)}>ปิด</button>
            </div>
          </div>
        </Portal>
      )}
    </div>
  );
}
