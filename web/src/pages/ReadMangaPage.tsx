import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api } from '../lib/supabase';
import type { Chapter, Work, MangaPageUrl } from '../lib/types';
import {
  IconBack,
  IconBook,
  IconChevronLeft,
  IconChevronRight,
  IconChevronUp,
  IconFlag,
  IconMoon,
  IconSun,
} from '../components/icons';
import { useApp } from '../context/AppContext';
import { useTheme } from '../context/ThemeContext';
import { CommentThread } from '../components/CommentThread';
import { MangaStripPage } from '../components/MangaStripPage';
import { PageLoading } from '../components/PageLoading';
import { ReaderAccessGate, type ReaderGateKind } from '../components/ReaderAccessGate';
import { isFreeEpisode, isCountryAllowed, needsPhoneVerify, readPathFor, seriesPathFor } from '../lib/access';
import { detectCountryCode } from '../lib/countries';
import { useReadingProgress } from '../hooks/useReadingProgress';
import { useQualifiedReadReporter } from '../hooks/useQualifiedReadReporter';
import { AutoUnlockToggle } from '../components/AutoUnlockToggle';
import { attemptAutoUnlock } from '../lib/autoUnlock';

export function ReadMangaPage() {
  const { workId, chapterId } = useParams();
  const nav = useNavigate();
  const { user, loading: authLoading } = useApp();
  const { theme, toggleTheme } = useTheme();
  const readerClass = theme === 'dark' ? 'theme-reader-dark' : 'theme-reader-light';
  const [work, setWork] = useState<Work | null>(null);
  const [chapter, setChapter] = useState<Chapter | null>(null);
  const [pages, setPages] = useState<MangaPageUrl[]>([]);
  const [siblings, setSiblings] = useState<Chapter[]>([]);
  const [gate, setGate] = useState<ReaderGateKind | null>(null);
  const [gateMessage, setGateMessage] = useState<string | undefined>();
  /** Bump to re-run the unlock check (e.g. right after auto-unlock was turned on) */
  const [retryKey, setRetryKey] = useState(0);
  const [loading, setLoading] = useState(true);
  const [chromeVisible, setChromeVisible] = useState(true);
  const [showToTop, setShowToTop] = useState(false);
  const lastScrollY = useRef(0);
  const shellRef = useRef<HTMLDivElement>(null);

  useReadingProgress(workId, chapterId, !!user && pages.length > 0 && !gate);
  useQualifiedReadReporter(chapterId, !!user && pages.length > 0 && !gate, 0.7);

  useEffect(() => {
    if (authLoading || !workId || !chapterId) return;
    let cancelled = false;
    setLoading(true);
    setGate(null);
    setGateMessage(undefined);
    setPages([]);
    setSiblings([]);
    setChromeVisible(true);
    (async () => {
      try {
        const w = await api.getWork(workId);
        const c = await api.getChapter(chapterId);
        if (cancelled) return;
        setWork(w);
        setChapter(c);

        const country = await detectCountryCode();
        if (cancelled) return;
        if (!isCountryAllowed(w.country_access_mode, w.country_codes, country)) {
          setGate('country_blocked');
          return;
        }
        if (needsPhoneVerify(w, user)) {
          setGate(user ? 'need_phone' : 'need_login');
          return;
        }

        const free = isFreeEpisode(w, c);
        const unlocked = await api.isChapterUnlocked(chapterId);
        if (cancelled) return;

        if (!unlocked) {
          if (!user) {
            setGate('need_login');
            return;
          }
          if (!free) {
            const attempt = await attemptAutoUnlock(c);
            if (cancelled) return;
            if (!attempt.ok) {
              setGate(attempt.gate);
              setGateMessage(attempt.message);
              return;
            }
          }
        }

        const [urls, chs] = await Promise.all([
          api.getMangaPageUrls(chapterId),
          api.listChapters(workId).catch(() => [] as Chapter[]),
        ]);
        if (cancelled) return;
        if (!urls.length) throw new Error('no pages');
        setPages(urls);
        setSiblings(chs);
        void api.recordChapterView?.(chapterId);
      } catch (err) {
        if (!cancelled) {
          setGate('error');
          const msg = err instanceof Error ? err.message : '';
          if (/sign|storage|UNAUTHORIZED|ยังไม่ได้ปลดล็อก/i.test(msg)) {
            setGateMessage('ปลดล็อกแล้วแต่โหลดหน้าคอมิกไม่สำเร็จ — ลองรีเฟรช หรือกลับหน้าเรื่องแล้วเข้าใหม่');
          } else if (/no pages|NOT_FOUND/i.test(msg)) {
            setGateMessage('ตอนนี้ยังไม่มีหน้าคอมิกในระบบ หรือโหลดหน้าไม่สำเร็จ');
          } else {
            setGateMessage('โหลดตอนไม่สำเร็จ — ลองรีเฟรชอีกครั้ง');
          }
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [workId, chapterId, user, authLoading, retryKey]);

  useEffect(() => {
    if (gate || loading) return;
    lastScrollY.current = window.scrollY;

    function onScroll() {
      const y = window.scrollY;
      const delta = y - lastScrollY.current;
      const nearBottom = window.innerHeight + y >= document.documentElement.scrollHeight - 160;
      setShowToTop(y > 320);
      if (y < 48 || nearBottom) {
        setChromeVisible(true);
      } else if (delta > 8) {
        setChromeVisible(false);
      } else if (delta < -8) {
        setChromeVisible(true);
      }
      lastScrollY.current = y;
    }

    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, [gate, loading, chapterId]);

  // Soft content protection: block save/copy/context-menu on the strip.
  // OS screenshots / DevTools cannot be fully blocked in a normal browser.
  useEffect(() => {
    if (gate || loading || !pages.length) return;

    function block(e: Event) {
      e.preventDefault();
    }

    function onKeyDown(e: KeyboardEvent) {
      const key = e.key.toLowerCase();
      if ((e.ctrlKey || e.metaKey) && (key === 's' || key === 'p' || key === 'u')) {
        e.preventDefault();
      }
      if (key === 'printscreen') {
        e.preventDefault();
      }
    }

    const root = shellRef.current;
    root?.addEventListener('contextmenu', block);
    root?.addEventListener('dragstart', block);
    root?.addEventListener('copy', block);
    root?.addEventListener('cut', block);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      root?.removeEventListener('contextmenu', block);
      root?.removeEventListener('dragstart', block);
      root?.removeEventListener('copy', block);
      root?.removeEventListener('cut', block);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [gate, loading, pages.length, chapterId]);

  if (gate) {
    const showAuto = Boolean(user && chapter && (gate === 'need_unlock' || gate === 'need_coins' || gate === 'auto_limit'));
    return (
      <ReaderAccessGate
        kind={gate}
        work={work}
        chapter={chapter}
        readerClass={readerClass}
        message={gateMessage}
        extra={showAuto && chapter ? (
          <AutoUnlockToggle
            target={{ id: chapter.id, coin_price: chapter.coin_price }}
            onEnabled={() => setRetryKey((k) => k + 1)}
          />
        ) : undefined}
      />
    );
  }

  if (loading || !work || !chapter || !pages.length) {
    return (
      <div className={`${readerClass} manga-reader`}>
        <PageLoading className="manga-reader-loading" label="กำลังโหลดหน้า…" />
      </div>
    );
  }

  const seriesPath = seriesPathFor(work);
  const idx = siblings.findIndex((c) => c.id === chapter.id);
  const prev = idx > 0 ? siblings[idx - 1] : null;
  const next = idx >= 0 && idx < siblings.length - 1 ? siblings[idx + 1] : null;
  const go = (c: Chapter) => nav(readPathFor(work, c.id));
  const chapterLabel = chapter.title?.trim()
    ? `ตอนที่ ${chapter.number} · ${chapter.title}`
    : `ตอนที่ ${chapter.number}`;

  function toggleChrome() {
    setChromeVisible((v) => !v);
  }

  function scrollToTop() {
    window.scrollTo({ top: 0, behavior: 'smooth' });
    setChromeVisible(true);
  }

  return (
    <div
      ref={shellRef}
      className={`${readerClass} manga-reader${chromeVisible ? '' : ' manga-reader-chrome-hidden'}`}
    >
      <header className="manga-reader-top">
        <button
          type="button"
          className="icon-btn manga-reader-icon"
          aria-label="กลับหน้าเรื่อง"
          onClick={() => nav(seriesPath)}
        >
          <IconBack size={20} />
        </button>
        <div className="manga-reader-title">
          <div className="manga-reader-title-main">{chapterLabel}</div>
          <div className="manga-reader-title-sub">{work.title}</div>
        </div>
        <Link
          to={seriesPath}
          className="icon-btn manga-reader-icon"
          aria-label="รายการตอน"
          title="รายการตอน"
        >
          <IconBook size={20} />
        </Link>
      </header>

      <main
        className="manga-reader-stage"
        onClick={toggleChrome}
        onContextMenu={(e) => e.preventDefault()}
        onDragStart={(e) => e.preventDefault()}
      >
        <div className="manga-strip" role="img" aria-label={`${chapterLabel} · ${pages.length} หน้า`}>
          {pages.map((pg) => (
            <MangaStripPage key={pg.page_number} url={pg.url} pageNumber={pg.page_number} />
          ))}
        </div>
      </main>

      <section className="manga-reader-end" onClick={(e) => e.stopPropagation()}>
        <div className="manga-reader-end-card">
          <p className="manga-reader-end-kicker">จบตอนนี้</p>
          <h2>{chapterLabel}</h2>
          <p className="manga-reader-end-meta">
            {work.title}
            {work.author_name ? ` · ${work.author_name}` : ''}
            {` · ${pages.length} หน้า`}
          </p>
        </div>
        {user && next && next.pricing === 'coin' && (
          <div className="manga-reader-autounlock">
            <AutoUnlockToggle target={{ id: next.id, coin_price: next.coin_price }} />
          </div>
        )}
        {user && (
          <div className="manga-reader-comments">
            <CommentThread chapterId={chapter.id} />
          </div>
        )}
      </section>

      <aside className="manga-reader-rail" aria-label="เครื่องมืออ่าน">
        <button
          type="button"
          className="manga-reader-rail-btn"
          aria-label={theme === 'dark' ? 'สลับเป็นโหมดสว่าง' : 'สลับเป็นโหมดมืด'}
          title={theme === 'dark' ? 'โหมดสว่าง' : 'โหมดมืด'}
          onClick={(e) => { e.stopPropagation(); toggleTheme(); }}
        >
          {theme === 'dark' ? <IconSun size={18} /> : <IconMoon size={18} />}
        </button>
        <button
          type="button"
          className={`manga-reader-rail-btn${showToTop ? '' : ' is-dim'}`}
          aria-label="กลับขึ้นบนสุด"
          title="ขึ้นบนสุด"
          onClick={(e) => { e.stopPropagation(); scrollToTop(); }}
        >
          <IconChevronUp size={18} />
        </button>
      </aside>

      <nav className="manga-reader-dock" aria-label="นำทางตอน">
        <button
          type="button"
          className="btn manga-reader-dock-btn"
          disabled={!prev}
          onClick={() => prev && go(prev)}
        >
          <IconChevronLeft size={18} />
          <span>ก่อน</span>
        </button>
        <button
          type="button"
          className="manga-reader-dock-center"
          onClick={() => nav(seriesPath)}
        >
          <span className="manga-reader-dock-ep">ตอนที่ {chapter.number}</span>
          <span className="manga-reader-dock-pages">{pages.length} หน้า</span>
        </button>
        <Link
          to={`/help/report?work=${encodeURIComponent(work.slug)}&chapter=${chapter.number}&title=${encodeURIComponent(work.title)}`}
          className="btn manga-reader-dock-btn manga-reader-dock-report"
          aria-label="รายงานปัญหา"
          onClick={(e) => e.stopPropagation()}
        >
          <IconFlag size={16} />
          <span>รายงาน</span>
        </Link>
        <button
          type="button"
          className="btn manga-reader-dock-btn"
          disabled={!next}
          onClick={() => next && go(next)}
        >
          <span>ถัดไป</span>
          <IconChevronRight size={18} />
        </button>
      </nav>
    </div>
  );
}
