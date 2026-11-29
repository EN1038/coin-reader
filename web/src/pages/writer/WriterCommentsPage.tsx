import { useOutletContext } from 'react-router-dom';
import { useEffect, useState } from 'react';
import { Badge } from '../../components/Badge';
import { PageLoading } from '../../components/PageLoading';
import { Select } from '../../components/Select';
import { toast } from '../../components/Toast';
import { UserAvatar } from '../../components/UserAvatar';
import { errMessage } from '../../context/AppContext';
import type { WriterCommentRow } from '../../lib/api';
import type { AuthorRecord } from '../../lib/types';
import { api } from '../../lib/supabase';
import { requireApprovedAuthor } from './WriterLayout';

type StatusFilter = 'visible' | 'hidden' | 'deleted' | 'all';

export function WriterCommentsPage() {
  const { author } = useOutletContext<{ author?: AuthorRecord }>();
  const gate = requireApprovedAuthor(author);
  const [status, setStatus] = useState<StatusFilter>('visible');
  const [rows, setRows] = useState<WriterCommentRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);

  async function load(st: StatusFilter = status) {
    setLoading(true);
    try {
      const list = await api.writerListComments?.({
        status: st,
        includeDeleted: st === 'all' || st === 'deleted',
        limit: 100,
      }) ?? [];
      setRows(list);
    } catch (e) {
      toast.error(errMessage(e));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (gate || !author) return;
    void load(status);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [author, gate, status]);

  async function setComment(id: string, next: 'visible' | 'hidden' | 'deleted') {
    setBusyId(id);
    try {
      await api.writerSetCommentStatus?.(id, next);
      toast.ok(next === 'deleted' ? 'ลบคอมเมนต์แล้ว' : next === 'hidden' ? 'ซ่อนแล้ว' : 'แสดงแล้ว');
      await load();
    } catch (e) {
      toast.error(errMessage(e));
    } finally {
      setBusyId(null);
    }
  }

  if (gate) return gate;

  return (
    <div className="writer-studio">
      <header className="writer-page-head">
        <div className="writer-page-head-copy">
          <p className="writer-eyebrow">การจัดการ</p>
          <h1 className="writer-page-title">คอมเมนต์</h1>
          <p className="writer-page-desc muted">จัดการคอมเมนต์บนผลงานของคุณ</p>
        </div>
      </header>

      <div className="creator-toolbar">
        <Select
          value={status}
          onChange={setStatus}
          options={[
            { value: 'visible', label: 'แสดงอยู่' },
            { value: 'hidden', label: 'ซ่อน' },
            { value: 'deleted', label: 'ลบแล้ว' },
            { value: 'all', label: 'ทั้งหมด' },
          ]}
          aria-label="สถานะคอมเมนต์"
        />
      </div>

      {loading ? (
        <PageLoading label="กำลังโหลดคอมเมนต์…" />
      ) : rows.length === 0 ? (
        <div className="writer-empty"><p>ไม่พบคอมเมนต์</p></div>
      ) : (
        <div className="creator-mgmt-list">
          {rows.map((c) => (
            <article key={c.id} className="creator-mgmt-item">
              <div className="row-between">
                <div style={{ display: 'flex', gap: 10, alignItems: 'center', minWidth: 0 }}>
                  <UserAvatar name={c.display_name} src={c.avatar_url} size={36} />
                  <div style={{ minWidth: 0 }}>
                    <strong>{c.display_name}</strong>
                    <div className="muted" style={{ fontSize: 12 }}>
                      {c.work_title || 'ผลงาน'}
                      {c.chapter_number != null ? ` · ตอน ${c.chapter_number}` : ''}
                      {' · '}
                      {new Date(c.created_at).toLocaleString('th-TH')}
                    </div>
                  </div>
                </div>
                <Badge kind={c.status === 'visible' ? 'ok' : c.status === 'hidden' ? 'note' : 'ex'}>
                  {c.status}
                </Badge>
              </div>
              <p style={{ margin: 0, fontSize: 14, lineHeight: 1.45, whiteSpace: 'pre-wrap' }}>{c.body}</p>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                {c.status !== 'visible' && (
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    disabled={busyId === c.id}
                    onClick={() => { void setComment(c.id, 'visible'); }}
                  >
                    แสดง
                  </button>
                )}
                {c.status !== 'hidden' && (
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    disabled={busyId === c.id}
                    onClick={() => { void setComment(c.id, 'hidden'); }}
                  >
                    ซ่อน
                  </button>
                )}
                {c.status !== 'deleted' && (
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    disabled={busyId === c.id}
                    onClick={() => { void setComment(c.id, 'deleted'); }}
                  >
                    ลบ
                  </button>
                )}
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
