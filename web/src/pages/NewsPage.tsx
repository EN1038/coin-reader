import { useEffect, useState } from 'react';
import { Link, Navigate, useSearchParams } from 'react-router-dom';
import { CreatorAnnouncementView } from '../components/CreatorAnnouncementView';
import { IconChevronRight } from '../components/icons';
import { PageLoading } from '../components/PageLoading';
import { Topbar } from '../components/Topbar';
import { useApp } from '../context/AppContext';
import {
  creatorAnnouncementImageUrl,
  listCreatorAnnouncements,
  type CreatorAnnouncement,
} from '../lib/creatorAnnouncements';
import { notifyError } from '../lib/errors';

/** Reader archive of published announcements aimed at readers (or both). */
export function NewsPage() {
  const { user, loading: authLoading } = useApp();
  const [params, setParams] = useSearchParams();
  const [rows, setRows] = useState<CreatorAnnouncement[]>([]);
  const [loading, setLoading] = useState(true);
  const selected = rows.find((r) => r.id === params.get('id'));

  useEffect(() => {
    if (authLoading || !user) return;
    let cancelled = false;
    listCreatorAnnouncements({ audience: 'reader' })
      .then((list) => {
        if (!cancelled) setRows(list);
      })
      .catch((e) => {
        if (!cancelled) notifyError(e);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [user, authLoading]);

  if (authLoading) return <PageLoading variant="full" label="กำลังโหลด…" />;
  if (!user) return <Navigate to="/auth/login?next=/news" replace />;

  return (
    <div className="page creator-news-page">
      <Topbar title="ประกาศ" back="/" showCoin={false} />
      <div className="pad" style={{ paddingTop: 12 }}>
        {!selected && (
          <header className="reader-news-head">
            <h1>ข่าวสารและประกาศ</h1>
            <p className="muted">อัปเดตจากทีมงาน Stock Comic อ่านย้อนหลังได้ทุกเวลา</p>
          </header>
        )}
        {loading ? (
          <PageLoading label="กำลังโหลดข่าวสาร…" />
        ) : selected ? (
          <div className="creator-news-detail">
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setParams({})}>
              ← ประกาศทั้งหมด
            </button>
            <CreatorAnnouncementView row={selected} />
          </div>
        ) : rows.length === 0 ? (
          <div className="card pad muted" style={{ textAlign: 'center' }}>
            <p>ยังไม่มีประกาศ</p>
            <Link className="btn btn-ghost btn-sm" to="/">
              กลับหน้าแรก
            </Link>
          </div>
        ) : (
          <div className="creator-news-list">
            {rows.map((row) => (
              <button
                key={row.id}
                type="button"
                className="creator-news-card"
                onClick={() => setParams({ id: row.id })}
              >
                {row.image_paths[0] && (
                  <img src={creatorAnnouncementImageUrl(row.image_paths[0])} alt="" loading="lazy" />
                )}
                <span className="creator-news-card-copy">
                  <small>{new Date(row.published_at || row.created_at).toLocaleDateString('th-TH')}</small>
                  <strong>{row.title}</strong>
                  <span>{row.body}</span>
                </span>
                <IconChevronRight size={18} aria-hidden />
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
