import { useOutletContext } from 'react-router-dom';
import { useEffect, useState } from 'react';
import { Badge } from '../../components/Badge';
import { IconBan } from '../../components/icons';
import { PageLoading } from '../../components/PageLoading';
import { Select } from '../../components/Select';
import { toast } from '../../components/Toast';
import { UserAvatar } from '../../components/UserAvatar';
import { errMessage } from '../../context/AppContext';
import type { WriterBlockRow, WriterCommentRow } from '../../lib/api';
import type { AuthorRecord } from '../../lib/types';
import { api } from '../../lib/supabase';
import { requireApprovedAuthor } from './WriterLayout';

type StatusFilter = 'visible' | 'hidden' | 'deleted' | 'all';
type Tab = 'comments' | 'blocks';

export function WriterCommentsPage() {
  const { author } = useOutletContext<{ author?: AuthorRecord }>();
  const gate = requireApprovedAuthor(author);
  const [tab, setTab] = useState<Tab>('comments');
  const [status, setStatus] = useState<StatusFilter>('visible');
  const [rows, setRows] = useState<WriterCommentRow[]>([]);
  const [blocks, setBlocks] = useState<WriterBlockRow[]>([]);
  const [blockedIds, setBlockedIds] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);

  async function loadComments(st: StatusFilter = status) {
    const list = await api.writerListComments?.({
      status: st,
      includeDeleted: st === 'all' || st === 'deleted',
      limit: 100,
    }) ?? [];
    setRows(list);
  }

  async function loadBlocks() {
    const list = await api.writerListBlocks?.(200) ?? [];
    setBlocks(list);
    setBlockedIds(new Set(list.map((b) => b.user_id)));
  }

  async function loadAll(st: StatusFilter = status) {
    setLoading(true);
    try {
      await Promise.all([loadComments(st), loadBlocks()]);
    } catch (e) {
      toast.error(errMessage(e));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (gate || !author) return;
    void loadAll(status);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [author, gate, status]);

  async function setComment(id: string, next: 'visible' | 'hidden' | 'deleted') {
    setBusyId(id);
    try {
      await api.writerSetCommentStatus?.(id, next);
      toast.ok(next === 'deleted' ? 'ลบคอมเมนต์แล้ว' : next === 'hidden' ? 'ซ่อนแล้ว' : 'แสดงแล้ว');
      await loadComments();
    } catch (e) {
      toast.error(errMessage(e));
    } finally {
      setBusyId(null);
    }
  }

  async function blockUser(userId: string, displayName: string) {
    if (!api.writerBlockUser) {
      toast.error('ยังไม่รองรับการบล็อก');
      return;
    }
    if (!window.confirm(`บล็อก «${displayName}»?\nจะซ่อนคอมเมนต์ของคนนี้บนผลงานคุณ และกันไม่ให้คอมเมนต์ใหม่`)) {
      return;
    }
    setBusyId(userId);
    try {
      await api.writerBlockUser(userId);
      toast.ok(`บล็อก ${displayName} แล้ว`);
      await loadAll();
    } catch (e) {
      toast.error(errMessage(e));
    } finally {
      setBusyId(null);
    }
  }

  async function unblockUser(userId: string, displayName: string) {
    if (!api.writerUnblockUser) return;
    if (!window.confirm(`ปลดบล็อก «${displayName}»?`)) return;
    setBusyId(userId);
    try {
      await api.writerUnblockUser(userId);
      toast.ok(`ปลดบล็อก ${displayName} แล้ว`);
      await loadBlocks();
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
          <p className="writer-page-desc muted">
            จัดการคอมเมนต์บนผลงานของคุณ และบล็อกผู้อ่านที่ป่วน
          </p>
        </div>
      </header>

      <div className="chips" style={{ paddingLeft: 0, paddingRight: 0 }}>
        <button
          type="button"
          className={tab === 'comments' ? 'on' : undefined}
          onClick={() => setTab('comments')}
        >
          คอมเมนต์
        </button>
        <button
          type="button"
          className={tab === 'blocks' ? 'on' : undefined}
          onClick={() => setTab('blocks')}
        >
          รายการบล็อก{blocks.length ? ` (${blocks.length})` : ''}
        </button>
      </div>

      {tab === 'comments' ? (
        <>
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
              {rows.map((c) => {
                const isBlocked = blockedIds.has(c.user_id);
                return (
                  <article key={c.id} className="creator-mgmt-item">
                    <div className="row-between">
                      <div style={{ display: 'flex', gap: 10, alignItems: 'center', minWidth: 0 }}>
                        <UserAvatar name={c.display_name} src={c.avatar_url} size={36} />
                        <div style={{ minWidth: 0 }}>
                          <strong>{c.display_name}</strong>
                          {isBlocked ? (
                            <span style={{ marginLeft: 8 }}><Badge kind="ex">บล็อกแล้ว</Badge></span>
                          ) : null}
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
                      {!isBlocked && c.user_id ? (
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          disabled={busyId === c.user_id || busyId === c.id}
                          onClick={() => { void blockUser(c.user_id, c.display_name); }}
                          title="บล็อกผู้ใช้นี้"
                          style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
                        >
                          <IconBan size={14} />
                          <span>บล็อก</span>
                        </button>
                      ) : null}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </>
      ) : loading ? (
        <PageLoading label="กำลังโหลดรายการบล็อก…" />
      ) : blocks.length === 0 ? (
        <div className="writer-empty">
          <p>ยังไม่มีใครในรายการบล็อก</p>
          <p className="muted" style={{ fontSize: 13, marginTop: 8 }}>
            กด «บล็อก» จากคอมเมนต์เพื่อกันผู้อ่านคนนั้นคอมเมนต์บนผลงานคุณ
          </p>
        </div>
      ) : (
        <div className="creator-mgmt-list">
          {blocks.map((b) => (
            <article key={b.user_id} className="creator-mgmt-item">
              <div className="row-between">
                <div style={{ display: 'flex', gap: 10, alignItems: 'center', minWidth: 0 }}>
                  <UserAvatar name={b.display_name} src={b.avatar_url} size={36} />
                  <div style={{ minWidth: 0 }}>
                    <strong>{b.display_name}</strong>
                    <div className="muted" style={{ fontSize: 12 }}>
                      บล็อกเมื่อ {new Date(b.created_at).toLocaleString('th-TH')}
                      {b.note ? ` · ${b.note}` : ''}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  disabled={busyId === b.user_id}
                  onClick={() => { void unblockUser(b.user_id, b.display_name); }}
                >
                  ปลดบล็อก
                </button>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
