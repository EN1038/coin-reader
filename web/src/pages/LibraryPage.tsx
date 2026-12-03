import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { BrandMascot } from '../components/BrandAssets';
import { Cover } from '../components/CoverCard';
import { PageLoading } from '../components/PageLoading';
import { SeriesCard } from '../components/SeriesCard';
import { IconClock, IconShelf } from '../components/icons';
import { useApp } from '../context/AppContext';
import { readPathFor } from '../lib/access';
import { relativeTime } from '../lib/format';
import { api } from '../lib/supabase';
import type { ReadingProgress, Work } from '../lib/types';

type HistoryRow = {
  progress: ReadingProgress;
  work: Work;
  chapterLabel: string;
};

export function LibraryPage() {
  const { user, loading: authLoading } = useApp();
  const nav = useNavigate();
  const [sp, setSp] = useSearchParams();
  const tab = sp.get('tab') === 'history' ? 'history' : 'followed';
  const [followed, setFollowed] = useState<Work[]>([]);
  const [history, setHistory] = useState<HistoryRow[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (authLoading) return;
    if (!user) {
      nav('/auth/login?next=/library');
      return;
    }
    let alive = true;
    setLoading(true);
    (async () => {
      const [shelf, all, hist] = await Promise.all([
        api.listBookshelf(),
        api.listWorks({ kind: 'manga' }),
        api.listHistory(),
      ]);
      if (!alive) return;
      setFollowed(shelf.map((s) => all.find((w) => w.id === s.work_id)).filter(Boolean) as Work[]);
      const rows = await Promise.all(hist.map(async (p) => {
        const work = all.find((w) => w.id === p.work_id);
        if (!work) return null;
        let chapterLabel = 'ตอนที่อ่าน';
        try {
          const c = await api.getChapter(p.chapter_id);
          chapterLabel = `ตอนที่ ${c.number} · ${c.title}`;
        } catch { /* keep fallback */ }
        return { progress: p, work, chapterLabel } satisfies HistoryRow;
      }));
      if (!alive) return;
      setHistory(rows.filter(Boolean) as HistoryRow[]);
    })()
      .catch(() => {
        if (alive) {
          setFollowed([]);
          setHistory([]);
        }
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [user, nav, authLoading]);

  if (authLoading) return <PageLoading variant="full" label="กำลังตรวจสอบเซสชัน…" />;

  return (
    <div className="library-page">
      <div className="page-head library-head">
        <h1><IconShelf size={26} className="sec-ic" />ชั้นหนังสือ</h1>
        <p className="muted">
          {loading
            ? 'กำลังโหลดชั้นหนังสือ…'
            : `ติดตาม ${followed.length} · ประวัติ ${history.length}`}
        </p>
      </div>

      <div className="cm-rank-tabs library-tabs" role="tablist" aria-label="แท็บชั้นหนังสือ">
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'followed'}
          className={tab === 'followed' ? 'on' : undefined}
          onClick={() => setSp({})}
        >
          <IconShelf size={15} /> ติดตาม
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'history'}
          className={tab === 'history' ? 'on' : undefined}
          onClick={() => setSp({ tab: 'history' })}
        >
          <IconClock size={15} /> ประวัติ
        </button>
      </div>

      {loading ? (
        <PageLoading label="กำลังโหลดชั้นหนังสือ…" />
      ) : tab === 'followed' ? (
        followed.length === 0 ? (
          <div className="cm-empty library-empty">
            <BrandMascot size="sm" />
            <p>ยังไม่ได้ติดตามเรื่อง</p>
            <Link to="/discover" className="btn btn-primary btn-sm">ไปค้นพบ</Link>
          </div>
        ) : (
          <div className="cm-grid">
            {followed.map((w) => <SeriesCard key={w.id} work={w} />)}
          </div>
        )
      ) : history.length === 0 ? (
        <div className="cm-empty library-empty">
          <BrandMascot size="sm" />
          <p>ยังไม่มีประวัติการอ่าน</p>
          <Link to="/discover" className="btn btn-ghost btn-sm">เริ่มเลือกเรื่อง</Link>
        </div>
      ) : (
        <ul className="library-history">
          {history.map((row) => {
            const pct = Math.max(0, Math.min(99, Math.round((row.progress.position || 0) * 100)));
            return (
              <li key={row.progress.work_id}>
                <Link
                  to={readPathFor(row.work, row.progress.chapter_id)}
                  className="library-history-row"
                >
                  <span className="library-history-cover">
                    <Cover work={row.work} />
                  </span>
                  <span className="library-history-copy">
                    <strong>{row.work.title}</strong>
                    <small>{row.chapterLabel}</small>
                    <small className="library-history-time">{relativeTime(row.progress.updated_at)}</small>
                    {pct > 0 ? (
                      <span className="cm-progress" aria-label={`ความคืบหน้า ${pct}%`}>
                        <span style={{ width: `${pct}%` }} />
                      </span>
                    ) : null}
                  </span>
                  <span className="btn btn-primary btn-sm">อ่านต่อ</span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
