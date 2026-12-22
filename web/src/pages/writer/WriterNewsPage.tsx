import { useEffect, useState } from 'react';
import { Link, useOutletContext, useSearchParams } from 'react-router-dom';
import { CreatorAnnouncementView } from '../../components/CreatorAnnouncementView';
import { IconChevronLeft } from '../../components/icons';
import { PageLoading } from '../../components/PageLoading';
import { creatorAnnouncementImageUrl, listCreatorAnnouncements, type CreatorAnnouncement } from '../../lib/creatorAnnouncements';
import { notifyError } from '../../lib/errors';
import type { AuthorRecord } from '../../lib/types';
import { requireApprovedAuthor } from './WriterLayout';

export function WriterNewsPage() {
  const { author } = useOutletContext<{ author?: AuthorRecord }>();
  const gate = requireApprovedAuthor(author);
  const [params, setParams] = useSearchParams();
  const [rows, setRows] = useState<CreatorAnnouncement[]>([]);
  const [loading, setLoading] = useState(true);
  const selected = rows.find((r) => r.id === params.get('id'));

  useEffect(() => {
    if (gate || !author) return;
    let cancelled = false;
    listCreatorAnnouncements({ audience: 'creator' }).then((list) => { if (!cancelled) setRows(list); })
      .catch(notifyError).finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [author, gate]);

  if (gate) return gate;
  return (
    <div className="writer-studio creator-news-page">
      <header className="writer-page-head">
        <div className="writer-page-head-copy">
          <p className="writer-eyebrow">Stock Comic Creator</p>
          <h1 className="writer-page-title">ข่าวสารและประกาศ</h1>
          <p className="muted">อัปเดตจากทีมงาน อ่านย้อนหลังได้ทุกเวลา</p>
        </div>
      </header>
      {loading ? <PageLoading label="กำลังโหลดข่าวสาร…" /> : selected ? (
        <div className="creator-news-detail">
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setParams({})}><IconChevronLeft size={16} aria-hidden /><span>ข่าวสารทั้งหมด</span></button>
          <CreatorAnnouncementView row={selected} />
        </div>
      ) : rows.length === 0 ? (
        <div className="writer-empty"><p>ยังไม่มีประกาศ</p><Link to="/writer">กลับแดชบอร์ด</Link></div>
      ) : (
        <div className="creator-news-list">
          {rows.map((row) => (
            <button key={row.id} type="button" className="creator-news-card" onClick={() => setParams({ id: row.id })}>
              {row.image_paths[0] ? <img src={creatorAnnouncementImageUrl(row.image_paths[0])} alt="" loading="lazy" /> : <span className="creator-news-card-fallback" />}
              <span className="creator-news-card-copy">
                <small>{new Date(row.published_at || row.created_at).toLocaleDateString('th-TH')}</small>
                <strong>{row.title}</strong>
                <span>{row.body}</span>
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
