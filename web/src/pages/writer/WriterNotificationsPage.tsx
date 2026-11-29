import { useOutletContext } from 'react-router-dom';
import { useEffect, useState } from 'react';
import { PageLoading } from '../../components/PageLoading';
import { toast } from '../../components/Toast';
import { errMessage } from '../../context/AppContext';
import type { AuthorRecord, AppNotification } from '../../lib/types';
import { api } from '../../lib/supabase';
import { requireApprovedAuthor } from './WriterLayout';

export function WriterNotificationsPage() {
  const { author } = useOutletContext<{ author?: AuthorRecord }>();
  const gate = requireApprovedAuthor(author);
  const [rows, setRows] = useState<AppNotification[]>([]);
  const [loading, setLoading] = useState(true);

  async function load() {
    setLoading(true);
    try {
      const list = await api.listNotifications?.(50) ?? [];
      setRows(list);
    } catch (e) {
      toast.error(errMessage(e));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (gate || !author) return;
    void load();
  }, [author, gate]);

  async function markAll() {
    try {
      const n = await api.markNotificationsRead?.() ?? 0;
      toast.ok(n > 0 ? `อ่านแล้ว ${n} รายการ` : 'ไม่มีรายการใหม่');
      await load();
    } catch (e) {
      toast.error(errMessage(e));
    }
  }

  if (gate) return gate;

  return (
    <div className="writer-studio">
      <header className="writer-page-head">
        <div className="writer-page-head-copy">
          <p className="writer-eyebrow">การจัดการ</p>
          <h1 className="writer-page-title">การแจ้งเตือน</h1>
        </div>
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => { void markAll(); }}>
          อ่านทั้งหมด
        </button>
      </header>

      {loading ? (
        <PageLoading label="กำลังโหลดการแจ้งเตือน…" />
      ) : rows.length === 0 ? (
        <div className="writer-empty"><p>ยังไม่มีการแจ้งเตือน</p></div>
      ) : (
        <div className="creator-mgmt-list">
          {rows.map((n) => (
            <article
              key={n.id}
              className="creator-mgmt-item"
              style={{ opacity: n.read ? 0.72 : 1 }}
            >
              <div className="row-between">
                <strong>{n.title}</strong>
                {!n.read && (
                  <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--creator-accent-2, var(--primary))' }}>
                    ใหม่
                  </span>
                )}
              </div>
              {n.body && <p style={{ margin: 0, fontSize: 14, lineHeight: 1.45 }}>{n.body}</p>}
              <div className="muted" style={{ fontSize: 12 }}>
                {n.kind}
                {' · '}
                {new Date(n.created_at).toLocaleString('th-TH')}
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
