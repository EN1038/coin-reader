import { useEffect, useMemo, useState } from 'react';
import { Badge } from '../../components/Badge';
import { AdminPageHeader } from '../../components/AdminModal';
import { PillMenu } from '../../components/PillMenu';
import { toast } from '../../components/Toast';
import { useApp } from '../../context/AppContext';
import type { AdminTakedownRow } from '../../lib/api';
import { api, isMockMode } from '../../lib/supabase';
import { mockDb } from '../../lib/mock/store';
import { notifyError } from '../../lib/errors';

type TdFilter = 'all' | 'received' | 'reviewing' | 'resolved' | 'rejected';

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

  async function act(id: string, decision: 'reviewing' | 'resolved' | 'rejected') {
    setBusyId(id);
    try {
      if (useMock) {
        mockDb.reviewTakedown(id, decision, decision === 'resolved' ? 'takedown mock' : decision);
        setList(fromMock());
      } else if (api.reviewAdminTakedown) {
        await api.reviewAdminTakedown(
          id,
          decision,
          decision === 'resolved' ? 'takedown approved — no reader refund' : decision,
        );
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

  return (
    <div className="admin-page">
      <AdminPageHeader
        title="Takedown"
        desc={useMock
          ? 'เมื่อ resolved จะตั้งงาน writer เป็น takedown · ไม่คืนเหรียญผู้อ่าน'
          : 'เมื่อ resolved จะตั้งสถานะเรื่องเป็น takedown · ไม่คืน Gold ผู้อ่าน'}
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
              {!closed && (
                <div style={{ display: 'flex', gap: 8, marginTop: 10, flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    disabled={busyId === r.id}
                    onClick={() => { void act(r.id, 'reviewing'); }}
                  >
                    กำลังตรวจ
                  </button>
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    disabled={busyId === r.id}
                    onClick={() => { void act(r.id, 'resolved'); }}
                  >
                    ปิด resolved
                  </button>
                  <button
                    type="button"
                    className="btn btn-danger btn-sm"
                    disabled={busyId === r.id}
                    onClick={() => { void act(r.id, 'rejected'); }}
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
    </div>
  );
}
