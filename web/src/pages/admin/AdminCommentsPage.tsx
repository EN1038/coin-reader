import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Badge } from '../../components/Badge';
import { AdminModal, AdminPageHeader } from '../../components/AdminModal';
import { PageLoading } from '../../components/PageLoading';
import { PillMenu } from '../../components/PillMenu';
import { SearchInput, TextArea } from '../../components/TextInput';
import { toast } from '../../components/Toast';
import { useApp } from '../../context/AppContext';
import type { AdminCommentRow } from '../../lib/api';
import { api, isMockMode } from '../../lib/supabase';
import { notifyError, notifyCode } from '../../lib/errors';
import { AdminProfilePostsPanel } from './AdminProfilePostsPanel';

type StatusFilter = 'all' | 'visible' | 'hidden' | 'deleted';
type ConfirmAction = 'hidden' | 'deleted' | 'visible';

const STATUS_OPTIONS: { value: StatusFilter; label: string }[] = [
  { value: 'all', label: 'ทุกสถานะ' },
  { value: 'visible', label: 'แสดง' },
  { value: 'hidden', label: 'ปิดแล้ว' },
  { value: 'deleted', label: 'ลบแล้ว' },
];

function statusBadge(status: AdminCommentRow['status']): 'ok' | 'note' | 'danger' {
  if (status === 'visible') return 'ok';
  if (status === 'hidden') return 'note';
  return 'danger';
}

function statusLabel(status: AdminCommentRow['status']): string {
  if (status === 'visible') return 'แสดง';
  if (status === 'hidden') return 'ปิด';
  return 'ลบ';
}

function targetLabel(row: AdminCommentRow): string {
  if (row.chapter_number != null) {
    return `${row.work_title || 'เรื่อง'} · ตอน ${row.chapter_number}${row.chapter_title ? ` · ${row.chapter_title}` : ''}`;
  }
  if (row.work_title) return `${row.work_title} · คอมเมนต์เรื่อง`;
  return 'คอมเมนต์';
}

function actionTitle(action: ConfirmAction): string {
  if (action === 'hidden') return 'ปิดคอมเมนต์';
  if (action === 'deleted') return 'ลบคอมเมนต์';
  return 'เปิดแสดงคอมเมนต์';
}

function actionNote(action: ConfirmAction): string {
  if (action === 'hidden') return 'ปิดโดยแอดมิน';
  if (action === 'deleted') return 'ลบโดยแอดมิน';
  return 'เปิดแสดงโดยแอดมิน';
}

function defaultReason(action: ConfirmAction): string {
  if (action === 'hidden') return 'ปิดโดยแอดมิน';
  if (action === 'deleted') return 'ลบโดยแอดมิน';
  return 'เปิดแสดงโดยแอดมิน';
}

export function AdminCommentsPage() {
  const { isMock } = useApp();
  const useMock = isMock || isMockMode;
  const [status, setStatus] = useState<StatusFilter>('visible');
  const [q, setQ] = useState('');
  const [list, setList] = useState<AdminCommentRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<{
    row: AdminCommentRow;
    action: ConfirmAction;
  } | null>(null);
  const [reason, setReason] = useState('');

  async function load() {
    setLoading(true);
    try {
      if (!api.listAdminComments) {
        setList([]);
        return;
      }
      setList(await api.listAdminComments({
        status,
        q: q.trim() || undefined,
        limit: 200,
      }));
    } catch (e) {
      notifyError(e);
      setList([]);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, [status, useMock]);

  useEffect(() => {
    const t = window.setTimeout(() => { void load(); }, 250);
    return () => window.clearTimeout(t);
  }, [q]);

  function openConfirm(row: AdminCommentRow, action: ConfirmAction) {
    setConfirm({ row, action });
    setReason(defaultReason(action));
  }

  function closeConfirm() {
    setConfirm(null);
    setReason('');
  }

  async function confirmAction() {
    if (!confirm || !api.setAdminCommentStatus) {
      notifyCode('SYS-015');
      return;
    }
    const note = reason.trim() || actionNote(confirm.action);
    setBusyId(confirm.row.id);
    try {
      await api.setAdminCommentStatus(confirm.row.id, confirm.action, note);
      toast.ok(
        confirm.action === 'hidden'
          ? 'ปิดคอมเมนต์แล้ว'
          : confirm.action === 'deleted'
            ? 'ลบคอมเมนต์แล้ว'
            : 'เปิดแสดงแล้ว',
      );
      closeConfirm();
      await load();
    } catch (e) {
      notifyError(e);
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="admin-page">
      <AdminPageHeader
        title="ลบ / ปิดคอมเมนต์"
        desc={useMock
          ? 'ปิดหรือลบคอมเมนต์ทีละรายการ (mock) — ต้องยืนยันก่อนทุกครั้ง'
          : 'ปิดหรือลบคอมเมนต์ทีละรายการ — ต้องยืนยันก่อนทุกครั้ง · ไม่ต้องระงับทั้งเรื่อง'}
        action={(
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => { void load(); }}>
            รีเฟรช
          </button>
        )}
      />

      <div className="admin-toolbar" style={{ marginBottom: 12 }}>
        <SearchInput
          variant="pill"
          size="sm"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onClear={() => setQ('')}
          placeholder="ค้นหาข้อความ / ชื่อ / เรื่อง"
          aria-label="ค้นหาคอมเมนต์"
          shellClassName="admin-users-search"
        />
        <PillMenu value={status} options={STATUS_OPTIONS} onChange={setStatus} ariaLabel="กรองสถานะคอมเมนต์" />
        <span className="muted" style={{ fontSize: 12 }}>
          {loading ? 'กำลังโหลด…' : `${list.length} รายการ`}
        </span>
      </div>

      <div className="card admin-table-card">
        {loading ? (
          <PageLoading variant="inline" label="กำลังโหลดคอมเมนต์…" />
        ) : (
          <table className="admin-table">
            <thead>
              <tr>
                <th>ผู้ใช้</th>
                <th>เป้าหมาย</th>
                <th>ข้อความ</th>
                <th>ถูกใจ</th>
                <th>เวลา</th>
                <th>สถานะ</th>
                <th>จัดการ</th>
              </tr>
            </thead>
            <tbody>
              {list.map((row) => (
                <tr key={row.id}>
                  <td>
                    <div style={{ fontWeight: 600 }}>{row.display_name}</div>
                  </td>
                  <td>
                    <div style={{ fontSize: 13, lineHeight: 1.4 }}>{targetLabel(row)}</div>
                    {row.work_slug && (
                      <Link
                        to={`/works/${row.work_slug}`}
                        target="_blank"
                        rel="noreferrer"
                        className="muted"
                        style={{ fontSize: 11 }}
                      >
                        เปิดเรื่อง
                      </Link>
                    )}
                  </td>
                  <td style={{ maxWidth: 320 }}>
                    <div
                      style={{
                        fontSize: 13,
                        lineHeight: 1.45,
                        whiteSpace: 'pre-wrap',
                        wordBreak: 'break-word',
                        display: '-webkit-box',
                        WebkitLineClamp: 4,
                        WebkitBoxOrient: 'vertical',
                        overflow: 'hidden',
                      }}
                      title={row.body}
                    >
                      {row.body}
                    </div>
                  </td>
                  <td>{row.like_count}</td>
                  <td className="muted" style={{ fontSize: 12, whiteSpace: 'nowrap' }}>
                    {new Date(row.created_at).toLocaleString('th-TH')}
                  </td>
                  <td>
                    <Badge kind={statusBadge(row.status)}>{statusLabel(row.status)}</Badge>
                  </td>
                  <td>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                      {row.status !== 'visible' && (
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          disabled={busyId === row.id}
                          onClick={() => openConfirm(row, 'visible')}
                        >
                          เปิดแสดง
                        </button>
                      )}
                      {row.status === 'visible' && (
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          disabled={busyId === row.id}
                          onClick={() => openConfirm(row, 'hidden')}
                        >
                          ปิด
                        </button>
                      )}
                      {row.status !== 'deleted' && (
                        <button
                          type="button"
                          className="btn btn-danger btn-sm"
                          disabled={busyId === row.id}
                          onClick={() => openConfirm(row, 'deleted')}
                        >
                          ลบ
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
              {!list.length && (
                <tr>
                  <td colSpan={7} className="muted" style={{ padding: 20 }}>
                    ยังไม่มีคอมเมนต์ในตัวกรองนี้
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        )}
      </div>

      <AdminModal
        open={!!confirm}
        title={confirm ? actionTitle(confirm.action) : 'ยืนยัน'}
        onClose={closeConfirm}
      >
        {confirm && (
          <div className="admin-modal-form" style={{ display: 'grid', gap: 12 }}>
            <p style={{ margin: 0, fontSize: 13, lineHeight: 1.5 }}>
              {confirm.action === 'hidden' && 'ปิดคอมเมนต์นี้จากสาธารณะ? ผู้ใช้อื่นจะไม่เห็นข้อความ'}
              {confirm.action === 'deleted' && 'ลบคอมเมนต์นี้จากสาธารณะ? กู้คืนได้ด้วยการเปิดแสดงใหม่'}
              {confirm.action === 'visible' && 'เปิดแสดงคอมเมนต์นี้อีกครั้งบนสาธารณะ?'}
            </p>
            <div
              className="card"
              style={{
                padding: 12,
                margin: 0,
                background: 'var(--bg)',
                border: '1px solid var(--line)',
              }}
            >
              <div style={{ fontWeight: 600, marginBottom: 4 }}>{confirm.row.display_name}</div>
              <div className="muted" style={{ fontSize: 12, marginBottom: 8 }}>
                {targetLabel(confirm.row)}
              </div>
              <div style={{ fontSize: 13, lineHeight: 1.45, whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
                {confirm.row.body}
              </div>
            </div>
            <div>
              <div className="muted" style={{ fontSize: 12, marginBottom: 4 }}>หมายเหตุ *</div>
              <TextArea
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                rows={2}
                aria-label="หมายเหตุการจัดการคอมเมนต์"
              />
            </div>
            <div className="admin-modal-actions">
              <button type="button" className="btn btn-ghost" onClick={closeConfirm}>ยกเลิก</button>
              <button
                type="button"
                className={confirm.action === 'deleted' ? 'btn btn-danger' : 'btn btn-primary'}
                disabled={busyId === confirm.row.id}
                onClick={() => { void confirmAction(); }}
              >
                {busyId === confirm.row.id
                  ? 'กำลังดำเนินการ…'
                  : confirm.action === 'hidden'
                    ? 'ยืนยันปิด'
                    : confirm.action === 'deleted'
                      ? 'ยืนยันลบ'
                      : 'ยืนยันเปิดแสดง'}
              </button>
            </div>
          </div>
        )}
      </AdminModal>

      <AdminProfilePostsPanel />
    </div>
  );
}
