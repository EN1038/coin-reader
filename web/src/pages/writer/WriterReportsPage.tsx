import { Link, useOutletContext } from 'react-router-dom';
import { useEffect, useState } from 'react';
import { Badge } from '../../components/Badge';
import { PageLoading } from '../../components/PageLoading';
import { toast } from '../../components/Toast';
import { errMessage } from '../../context/AppContext';
import type { WriterReportRow } from '../../lib/api';
import type { AuthorRecord } from '../../lib/types';
import { api } from '../../lib/supabase';
import { requireApprovedAuthor } from './WriterLayout';

export function WriterReportsPage() {
  const { author } = useOutletContext<{ author?: AuthorRecord }>();
  const gate = requireApprovedAuthor(author);
  const [rows, setRows] = useState<WriterReportRow[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (gate || !author) return;
    let cancelled = false;
    setLoading(true);
    api.writerListReports?.(100)
      .then((list) => { if (!cancelled) setRows(list); })
      .catch((e) => { if (!cancelled) toast.error(errMessage(e)); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [author, gate]);

  if (gate) return gate;

  return (
    <div className="writer-studio">
      <header className="writer-page-head">
        <div className="writer-page-head-copy">
          <p className="writer-eyebrow">การจัดการ</p>
          <h1 className="writer-page-title">รายงาน</h1>
          <p className="writer-page-desc muted">รายงานที่เกี่ยวกับผลงานของคุณ</p>
        </div>
      </header>

      {loading ? (
        <PageLoading label="กำลังโหลดรายงาน…" />
      ) : rows.length === 0 ? (
        <div className="writer-empty"><p>ยังไม่มีรายงาน</p></div>
      ) : (
        <div className="creator-mgmt-list">
          {rows.map((r) => (
            <article key={r.id} className="creator-mgmt-item">
              <div className="row-between">
                <div>
                  <strong>{r.work_title || 'ผลงาน'}</strong>
                  {r.chapter_number != null && (
                    <span className="muted" style={{ marginLeft: 8, fontSize: 12 }}>
                      ตอน {r.chapter_number}
                    </span>
                  )}
                </div>
                <Badge kind={r.status === 'open' ? 'note' : 'ok'}>{r.status}</Badge>
              </div>
              <p style={{ margin: 0, fontSize: 14, lineHeight: 1.45 }}>{r.reason}</p>
              <div className="muted" style={{ fontSize: 12 }}>
                โดย {r.reporter_name}
                {' · '}
                {new Date(r.created_at).toLocaleString('th-TH')}
                {r.work_slug && (
                  <>
                    {' · '}
                    <Link to={`/works/${r.work_slug}`}>ดูเรื่อง</Link>
                  </>
                )}
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
