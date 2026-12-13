import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api } from '../lib/supabase';
import type { Chapter, Work } from '../lib/types';
import { Badge } from '../components/Badge';
import { IconArrowLeft, IconArrowRight, IconBack, IconFlag } from '../components/icons';
import { useApp } from '../context/AppContext';
import { useTheme } from '../context/ThemeContext';
import { CommentThread } from '../components/CommentThread';
import { PageLoading } from '../components/PageLoading';
import { ReaderAccessGate, type ReaderGateKind } from '../components/ReaderAccessGate';
import { isCountryAllowed, isFreeEpisode, readPathFor } from '../lib/access';
import { detectCountryCode } from '../lib/countries';
import { useReadingProgress } from '../hooks/useReadingProgress';
import { useQualifiedReadReporter } from '../hooks/useQualifiedReadReporter';
import { AutoUnlockToggle } from '../components/AutoUnlockToggle';
import { attemptAutoUnlock } from '../lib/autoUnlock';

export function ReadNovelPage() {
  const { workId, chapterId } = useParams();
  const nav = useNavigate();
  const { user, loading: authLoading } = useApp();
  const { theme } = useTheme();
  const readerClass = theme === 'dark' ? 'theme-reader-dark' : 'theme-reader-light';
  const [work, setWork] = useState<Work | null>(null);
  const [chapter, setChapter] = useState<Chapter | null>(null);
  const [body, setBody] = useState('');
  const [siblings, setSiblings] = useState<Chapter[]>([]);
  const [gate, setGate] = useState<ReaderGateKind | null>(null);
  const [gateMessage, setGateMessage] = useState<string | undefined>();
  /** Bump to re-run the unlock check (e.g. right after auto-unlock was turned on) */
  const [retryKey, setRetryKey] = useState(0);
  const [loading, setLoading] = useState(true);

  useReadingProgress(workId, chapterId, !!user && !!body && !gate);
  useQualifiedReadReporter(chapterId, !!user && !!body && !gate, 0.8);

  useEffect(() => {
    if (authLoading || !workId || !chapterId) return;
    let cancelled = false;
    setLoading(true);
    setGate(null);
    setGateMessage(undefined);
    setBody('');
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
        const free = isFreeEpisode(w, c);
        const unlocked = await api.isChapterUnlocked(chapterId);
        if (cancelled) return;

        if (!unlocked && (c.status !== 'published' || new Date(c.published_at).getTime() > Date.now())) {
          setGate('error');
          setGateMessage('ตอนนี้ยังไม่ถึงเวลาเผยแพร่');
          return;
        }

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

        const [content, chs] = await Promise.all([
          api.getChapterContent(chapterId),
          api.listChapters(workId),
        ]);
        if (cancelled) return;
        setBody(content.body);
        setSiblings(chs);
        void api.recordChapterView?.(chapterId);
      } catch {
        if (!cancelled) setGate('error');
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [workId, chapterId, user, authLoading, retryKey]);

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

  if (loading || !work || !chapter || !body) {
    return (
      <div className={`${readerClass} reader-shell`}>
        <PageLoading label="กำลังโหลดตอน…" />
      </div>
    );
  }

  const idx = siblings.findIndex((c) => c.id === chapter.id);
  const prev = idx > 0 ? siblings[idx - 1] : null;
  const next = idx >= 0 && idx < siblings.length - 1 ? siblings[idx + 1] : null;
  const go = (c: Chapter) => nav(readPathFor(work, c.id));

  return (
    <div className={`${readerClass} reader-shell`}>
      <div className="reader-top">
        <button type="button" className="icon-btn" aria-label="ย้อนกลับ" onClick={() => nav(`/works/${work.slug}`)}>
          <IconBack size={20} />
        </button>
        <div style={{ flex: 1, textAlign: 'center', fontFamily: 'var(--font-head)', fontSize: 13, fontWeight: 600, color: 'var(--text-muted)' }}>
          ตอนที่ {chapter.number} · {chapter.title}
        </div>
        <span style={{ width: 40 }} />
      </div>
      <article className="reader-article">
        <h1 style={{ fontSize: 22, marginBottom: 8 }}>ตอนที่ {chapter.number} — {chapter.title}</h1>
        <div style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 24 }}>
          {work.title} · {work.author_name} · <Badge kind="ex">ข้อความตัวอย่าง</Badge>
          {!user && isFreeEpisode(work, chapter) && (
            <span> · อ่านฟรีโดยไม่ต้องสมัคร</span>
          )}
        </div>
        {body.split(/\n\n+/).map((para, i) => (
          <p key={i} style={{ marginBottom: '1.1em' }}>{para}</p>
        ))}
      </article>
      {user && <CommentThread chapterId={chapter.id} />}
      {user && next && next.pricing === 'coin' && (
        <div className="reader-autounlock">
          <AutoUnlockToggle target={{ id: next.id, coin_price: next.coin_price }} />
        </div>
      )}
      <div className="reader-nav">
        <button type="button" className="btn reader-nav-btn" disabled={!prev} onClick={() => prev && go(prev)}>
          <IconArrowLeft size={16} /> ก่อนหน้า
        </button>
        <Link
          to={`/help/report?work=${encodeURIComponent(work.slug)}&chapter=${chapter.number}&title=${encodeURIComponent(work.title)}`}
          className="btn reader-nav-btn"
          aria-label="รายงานปัญหา"
        >
          <IconFlag size={16} /> รายงาน
        </Link>
        <button type="button" className="btn reader-nav-btn" disabled={!next} onClick={() => next && go(next)}>
          ถัดไป <IconArrowRight size={16} />
        </button>
      </div>
    </div>
  );
}
