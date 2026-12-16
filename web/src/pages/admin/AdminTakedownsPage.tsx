import { useEffect, useMemo, useState } from 'react';
import { Badge } from '../../components/Badge';
import { AdminModal, AdminPageHeader } from '../../components/AdminModal';
import { PillMenu } from '../../components/PillMenu';
import { TextInput } from '../../components/TextInput';
import { toast } from '../../components/Toast';
import { useApp } from '../../context/AppContext';
import type { AdminTakedownRow } from '../../lib/api';
import { api, isMockMode } from '../../lib/supabase';
import { mockDb } from '../../lib/mock/store';
import { notifyError, notifyCode } from '../../lib/errors';

type TdFilter = 'all' | 'received' | 'reviewing' | 'resolved' | 'rejected';
type TdDecision = 'reviewing' | 'resolved' | 'rejected';

const OPTIONS: { value: TdFilter; label: string }[] = [
  { value: 'all', label: 'ทุกสถานะ' },
  { value: 'received', label: 'received' },
  { value: 'reviewing', label: 'reviewing' },
  { value: 'resolved', label: 'resolved' },
  { value: 'rejected', label: 'rejected' },
];

function fromMock(): AdminTakedownRow[] {
  return mockDb.getState().takedownRequests.map((r) => ({
    id: r.id,
    reporter_name: r.reporter_name,
    reporter_email: r.reporter_email,
    work_url: r.work_url,
    work_id: r.work_id,
    detail: r.detail,
    status: r.status,
    admin_notes: r.admin_notes,
    created_at: r.created_at,
  }));
}

export function AdminTakedownsPage() {
  const { isMock } = useApp();
  const useMock = isMock || isMockMode;
  const [status, setStatus] = useState<TdFilter>('all');
  const [list, setList] = useState<AdminTakedownRow[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [confirm, setConfirm] = useState<{ row: AdminTakedownRow; decision: 'resolved' | 'rejected' } | null>(null);
  const [reason, setReason] = useState('');

  async function load() {
    setLoading(true);
    try {
      if (useMock) {
        setList(fromMock());
      } else if (api.listAdminTakedowns) {
        setList(await api.listAdminTakedowns(status));
      } else {
        setList([]);
      }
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

  const filtered = useMemo(() => {
    if (useMock) {
      return status === 'all' ? list : list.filter((r) => r.status === status);
    }
    return list;
  }, [list, status, useMock]);

  async function act(id: string, decision: TdDecision, note: string) {
    setBusyId(id);
    try {
      if (useMock) {
        mockDb.reviewTakedown(id, decision, note);
        setList(fromMock());
      } else if (api.reviewAdminTakedown) {
        await api.reviewAdminTakedown(id, decision, note);
        await load();
      }
      toast.ok(
        decision === 'resolved' ? 'ปิดเรื่องแล้ว · งานถูกตั้งเป็น takedown' : `อัปเดตเป็น ${decision}`,
      );
    } catch (e) {
      notifyError(e);
    } finally {
      setBusyId(null);
    }
  }

  function openConfirm(row: AdminTakedownRow, decision: 'resolved' | 'rejected') {
    setReason('');
    setConfirm({ row, decision });
  }

  function closeConfirm() {
    setConfirm(null);
    setReason('');
  }

  async function submitConfirm() {
    if (!confirm) return;
    const note = reason.trim();
    if (note.length < 3) {
      notifyCode('VAL-214');
      return;
    }
    await act(confirm.row.id, confirm.decision, note);
    closeConfirm();
  }

  return (
    <div className="admin-page">
      <AdminPageHeader
        title="Takedown"
        desc={useMock
          ? 'เมื่อ resolved จะตั้งงาน writer เป็น takedown · ไม่คืนเหรียญผู้อ่าน · ต้องกรอกเหตุผล'
          : 'เมื่อ resolved จะตั้งสถานะเรื่องเป็น takedown · ไม่คืน Gold ผู้อ่าน · ต้องกรอกเหตุผล'}
      />
      <div className="admin-toolbar">
        <PillMenu value={status} options={OPTIONS} onChange={setStatus} ariaLabel="กรองสถานะ takedown" />
        <span className="muted" style={{ fontSize: 12 }}>
          {loading ? 'กำลังโหลด…' : `${filtered.length} รายการ`}
        </span>
      </div>
      <div className="admin-list">
        {filtered.map((r) => {
          const closed = r.status === 'resolved' || r.status === 'rejected';
          return (
            <div key={r.id} className="admin-list-item">
              <div className="row-between">
                <div style={{ fontWeight: 700 }}>{r.reporter_name}</div>
                <Badge kind={r.status === 'resolved' ? 'ok' : r.status === 'rejected' ? 'danger' : 'note'}>
                  {r.status === 'open' ? 'received' : r.status}
                </Badge>
              </div>
              <div className="muted" style={{ fontSize: 12 }}>
                {r.reporter_email} · {r.work_title ? `${r.work_title} · ` : ''}{r.work_url}
              </div>
              <p style={{ fontSize: 13, marginTop: 8, lineHeight: 1.5, whiteSpace: 'pre-wrap' }}>
                {r.detail}
              </p>
              {r.admin_notes ? (
                <p className="muted" style={{ fontSize: 12, marginTop: 6 }}>เหตุผลแอดมิน: {r.admin_notes}</p>
              ) : null}
              {!closed && (
                <div style={{ display: 'flex', gap: 8, marginTop: 10, flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    disabled={busyId === r.id}
                    onClick={() => { void act(r.id, 'reviewing', 'กำลังตรวจ'); }}
                  >
                    กำลังตรวจ
                  </button>
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    disabled={busyId === r.id}
                    onClick={() => openConfirm(r, 'resolved')}
                  >
                    ปิด resolved
                  </button>
                  <button
                    type="button"
                    className="btn btn-danger btn-sm"
                    disabled={busyId === r.id}
                    onClick={() => openConfirm(r, 'rejected')}
                  >
                    ปฏิเสธ
                  </button>
                </div>
              )}
            </div>
          );
        })}
        {!loading && !filtered.length && <div className="admin-list-item muted">ยังไม่มีคำขอ</div>}
      </div>

      <AdminModal
        open={!!confirm}
        title={confirm?.decision === 'resolved' ? 'ยืนยันปิด Takedown' : 'ยืนยันปฏิเสธคำขอ'}
        onClose={closeConfirm}
      >
        <div className="admin-detail">
          <p className="muted" style={{ fontSize: 13, margin: '0 0 12px', lineHeight: 1.45 }}>
            {confirm?.decision === 'resolved'
              ? 'เรื่องจะถูกตั้งเป็น takedown · กรอกเหตุผลแอดมินก่อนยืนยัน (ไม่คืน Gold ผู้อ่าน)'
              : 'ปฏิเสธคำร้องนี้ · กรอกเหตุผลแอดมินก่อนยืนยัน'}
          </p>
          {confirm?.row.work_title || confirm?.row.work_url ? (
            <p style={{ fontSize: 13, margin: '0 0 10px' }}>
              {confirm.row.work_title || confirm.row.work_url}
            </p>
          ) : null}
          <div>
            <div className="muted" style={{ fontSize: 12, marginBottom: 4 }}>เหตุผล *</div>
            <TextInput
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="เช่น ยืนยันละเมิดลิขสิทธิ์ตามหลักฐานที่ส่งมา"
              aria-label="เหตุผลแอดมินสำหรับ takedown"
            />
          </div>
          <div className="admin-modal-actions">
            <button type="button" className="btn btn-ghost" onClick={closeConfirm}>ยกเลิก</button>
            <button
              type="button"
              className={confirm?.decision === 'resolved' ? 'btn btn-primary' : 'btn btn-danger'}
              disabled={busyId === confirm?.row.id}
              onClick={() => { void submitConfirm(); }}
            >
              {busyId === confirm?.row.id ? 'กำลังบันทึก…' : 'ยืนยัน'}
            </button>
          </div>
        </div>
      </AdminModal>
    </div>
  );
}
