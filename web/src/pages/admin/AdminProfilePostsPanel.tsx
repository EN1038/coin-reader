import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Badge } from '../../components/Badge';
import { AdminModal } from '../../components/AdminModal';
import { PageLoading } from '../../components/PageLoading';
import { PillMenu } from '../../components/PillMenu';
import { SearchInput, TextArea } from '../../components/TextInput';
import { toast } from '../../components/Toast';
import type { AdminProfilePostCommentRow, AdminProfilePostRow } from '../../lib/api';
import { api } from '../../lib/supabase';
import { notifyError, notifyCode } from '../../lib/errors';

type StatusFilter = 'all' | 'visible' | 'hidden' | 'deleted';
type Kind = 'posts' | 'comments';
type ConfirmAction = 'hidden' | 'deleted' | 'visible';

const STATUS_OPTIONS: { value: StatusFilter; label: string }[] = [
  { value: 'all', label: 'ทุกสถานะ' },
  { value: 'visible', label: 'แสดง' },
  { value: 'hidden', label: 'ปิดแล้ว' },
  { value: 'deleted', label: 'ลบแล้ว' },
];

function statusBadge(status: StatusFilter): 'ok' | 'note' | 'danger' {
  if (status === 'visible') return 'ok';
  if (status === 'hidden') return 'note';
  return 'danger';
}

function statusLabel(status: string): string {
  if (status === 'visible') return 'แสดง';
  if (status === 'hidden') return 'ปิด';
  return 'ลบ';
}

export function AdminProfilePostsPanel() {
  const [kind, setKind] = useState<Kind>('posts');
  const [status, setStatus] = useState<StatusFilter>('visible');
  const [q, setQ] = useState('');
  const [posts, setPosts] = useState<AdminProfilePostRow[]>([]);
  const [comments, setComments] = useState<AdminProfilePostCommentRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<{
    id: string;
    label: string;
    body: string;
    action: ConfirmAction;
  } | null>(null);
  const [reason, setReason] = useState('');

  async function load() {
    setLoading(true);
    try {
      if (kind === 'posts') {
        if (!api.listAdminProfilePosts) {
          setPosts([]);
          return;
        }
        setPosts(await api.listAdminProfilePosts({ status, q: q.trim() || undefined, limit: 200 }));
      } else {
        if (!api.listAdminProfilePostComments) {
          setComments([]);
          return;
        }
        setComments(await api.listAdminProfilePostComments({ status, q: q.trim() || undefined, limit: 200 }));
      }
    } catch (e) {
      notifyError(e);
      setPosts([]);
      setComments([]);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, [status, kind]);

  useEffect(() => {
    const t = window.setTimeout(() => { void load(); }, 250);
    return () => window.clearTimeout(t);
  }, [q]);

  async function confirmAction() {
    if (!confirm) return;
    const note = reason.trim() || 'จัดการโดยแอดมิน';
    setBusyId(confirm.id);
    try {
      if (kind === 'posts') {
        if (!api.setAdminProfilePostStatus) {
          notifyCode('SYS-015');
          return;
        }
        await api.setAdminProfilePostStatus(confirm.id, confirm.action, note);
      } else {
        if (!api.setAdminProfilePostCommentStatus) {
          notifyCode('SYS-015');
          return;
        }
        await api.setAdminProfilePostCommentStatus(confirm.id, confirm.action, note);
      }
      toast.ok(confirm.action === 'visible' ? 'เปิดแสดงแล้ว' : confirm.action === 'hidden' ? 'ปิดแล้ว' : 'ลบแล้ว');
      setConfirm(null);
      await load();
    } catch (e) {
      notifyError(e);
    } finally {
      setBusyId(null);
    }
  }

  const rows = kind === 'posts' ? posts : comments;

  return (
    <section style={{ marginTop: 28 }}>
      <h2 style={{ margin: '0 0 8px', fontSize: 18 }}>โพสต์โปรไฟล์</h2>
      <p className="muted" style={{ margin: '0 0 12px', fontSize: 13 }}>
        ปิดหรือลบโพสต์และความคิดเห็นบนหน้าโปรไฟล์สาธารณะ
      </p>
      <div className="admin-toolbar" style={{ marginBottom: 12 }}>
        <PillMenu
          value={kind}
          options={[{ value: 'posts', label: 'โพสต์' }, { value: 'comments', label: 'ความคิดเห็นโพสต์' }]}
          onChange={setKind}
          ariaLabel="ประเภทโพสต์โปรไฟล์"
        />
        <SearchInput
          variant="pill"
          size="sm"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onClear={() => setQ('')}
          placeholder="ค้นหาข้อความหรือชื่อ"
          aria-label="ค้นหาโพสต์โปรไฟล์"
          shellClassName="admin-users-search"
        />
        <PillMenu value={status} options={STATUS_OPTIONS} onChange={setStatus} ariaLabel="กรองสถานะโพสต์โปรไฟล์" />
        <span className="muted" style={{ fontSize: 12 }}>
          {loading ? 'กำลังโหลด…' : `${rows.length} รายการ`}
        </span>
      </div>

      <div className="card admin-table-card">
        {loading ? (
          <PageLoading variant="inline" label="กำลังโหลดโพสต์โปรไฟล์…" />
        ) : (
          <table className="admin-table">
            <thead>
              <tr>
                <th>ผู้ใช้</th>
                <th>ข้อความ</th>
                <th>รายงาน</th>
                <th>เวลา</th>
                <th>สถานะ</th>
                <th>จัดการ</th>
              </tr>
            </thead>
            <tbody>
              {kind === 'posts' && posts.map((row) => (
                <tr key={row.id}>
                  <td>
                    <div style={{ fontWeight: 600 }}>{row.display_name}</div>
                    <Link to={`/u/${row.profile_id}?view=public&tab=posts&post=${row.id}`} target="_blank" rel="noreferrer" className="muted" style={{ fontSize: 11 }}>
                      เปิดโพสต์
                    </Link>
                  </td>
                  <td style={{ maxWidth: 320, fontSize: 13, whiteSpace: 'pre-wrap' }}>
                    {row.body || `(รูป ${row.image_count})`}
                  </td>
                  <td>{row.report_count}</td>
                  <td className="muted" style={{ fontSize: 12, whiteSpace: 'nowrap' }}>
                    {new Date(row.created_at).toLocaleString('th-TH')}
                  </td>
                  <td><Badge kind={statusBadge(row.status)}>{statusLabel(row.status)}</Badge></td>
                  <td>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                      {row.status !== 'visible' && (
                        <button type="button" className="btn btn-primary btn-sm" disabled={busyId === row.id} onClick={() => { setConfirm({ id: row.id, label: row.display_name, body: row.body, action: 'visible' }); setReason('เปิดแสดงโดยแอดมิน'); }}>
                          เปิดแสดง
                        </button>
                      )}
                      {row.status === 'visible' && (
                        <button type="button" className="btn btn-ghost btn-sm" disabled={busyId === row.id} onClick={() => { setConfirm({ id: row.id, label: row.display_name, body: row.body, action: 'hidden' }); setReason('ปิดโดยแอดมิน'); }}>
                          ปิด
                        </button>
                      )}
                      {row.status !== 'deleted' && (
                        <button type="button" className="btn btn-danger btn-sm" disabled={busyId === row.id} onClick={() => { setConfirm({ id: row.id, label: row.display_name, body: row.body, action: 'deleted' }); setReason('ลบโดยแอดมิน'); }}>
                          ลบ
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
              {kind === 'comments' && comments.map((row) => (
                <tr key={row.id}>
                  <td>
                    <div style={{ fontWeight: 600 }}>{row.display_name}</div>
                    <Link to={`/u/${row.profile_id}?view=public&tab=posts&post=${row.post_id}`} target="_blank" rel="noreferrer" className="muted" style={{ fontSize: 11 }}>
                      เปิดโพสต์
                    </Link>
                  </td>
                  <td style={{ maxWidth: 320, fontSize: 13, whiteSpace: 'pre-wrap' }}>{row.body}</td>
                  <td>{row.report_count}</td>
                  <td className="muted" style={{ fontSize: 12, whiteSpace: 'nowrap' }}>
                    {new Date(row.created_at).toLocaleString('th-TH')}
                  </td>
                  <td><Badge kind={statusBadge(row.status)}>{statusLabel(row.status)}</Badge></td>
                  <td>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                      {row.status !== 'visible' && (
                        <button type="button" className="btn btn-primary btn-sm" disabled={busyId === row.id} onClick={() => { setConfirm({ id: row.id, label: row.display_name, body: row.body, action: 'visible' }); setReason('เปิดแสดงโดยแอดมิน'); }}>
                          เปิดแสดง
                        </button>
                      )}
                      {row.status === 'visible' && (
                        <button type="button" className="btn btn-ghost btn-sm" disabled={busyId === row.id} onClick={() => { setConfirm({ id: row.id, label: row.display_name, body: row.body, action: 'hidden' }); setReason('ปิดโดยแอดมิน'); }}>
                          ปิด
                        </button>
                      )}
                      {row.status !== 'deleted' && (
                        <button type="button" className="btn btn-danger btn-sm" disabled={busyId === row.id} onClick={() => { setConfirm({ id: row.id, label: row.display_name, body: row.body, action: 'deleted' }); setReason('ลบโดยแอดมิน'); }}>
                          ลบ
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
              {!rows.length && (
                <tr>
                  <td colSpan={6} className="muted" style={{ padding: 20 }}>ยังไม่มีรายการในตัวกรองนี้</td>
                </tr>
              )}
            </tbody>
          </table>
        )}
      </div>

      <AdminModal open={!!confirm} title="ยืนยันการจัดการ" onClose={() => setConfirm(null)}>
        {confirm && (
          <div className="admin-modal-form" style={{ display: 'grid', gap: 12 }}>
            <p style={{ margin: 0, fontSize: 13 }}>{confirm.label}</p>
            <div className="card" style={{ padding: 12, margin: 0 }}>{confirm.body || 'ไม่มีข้อความ'}</div>
            <TextArea value={reason} onChange={(e) => setReason(e.target.value)} rows={2} aria-label="หมายเหตุ" />
            <div className="admin-modal-actions">
              <button type="button" className="btn btn-ghost" onClick={() => setConfirm(null)}>ยกเลิก</button>
              <button type="button" className={confirm.action === 'deleted' ? 'btn btn-danger' : 'btn btn-primary'} disabled={busyId === confirm.id} onClick={() => { void confirmAction(); }}>
                ยืนยัน
              </button>
            </div>
          </div>
        )}
      </AdminModal>
    </section>
  );
}
