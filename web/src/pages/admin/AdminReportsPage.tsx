import { useEffect, useMemo, useState } from 'react';
import { Badge } from '../../components/Badge';
import { AdminPageHeader } from '../../components/AdminModal';
import { PillMenu } from '../../components/PillMenu';
import { toast } from '../../components/Toast';
import { useApp } from '../../context/AppContext';
import type { AdminHelpReportRow } from '../../lib/api';
import { api, isMockMode } from '../../lib/supabase';
import { mockDb } from '../../lib/mock/store';
import { notifyError } from '../../lib/errors';

type ReportFilter = 'all' | 'open' | 'reviewed';

const OPTIONS: { value: ReportFilter; label: string }[] = [
  { value: 'all', label: 'ทุกสถานะ' },
  { value: 'open', label: 'open' },
  { value: 'reviewed', label: 'reviewed' },
];

function fromMock(): AdminHelpReportRow[] {
  return mockDb.getState().helpReports.map((r) => ({
    id: r.id,
    category: r.category,
    subject: r.subject,
    detail: r.detail,
    email: r.email,
    status: r.status,
    created_at: r.created_at,
  }));
}

export function AdminReportsPage() {
  const { isMock } = useApp();
  const useMock = isMock || isMockMode;
  const [status, setStatus] = useState<ReportFilter>('all');
  const [list, setList] = useState<AdminHelpReportRow[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  async function load() {
    setLoading(true);
    try {
      if (useMock) {
        setList(fromMock());
      } else if (api.listAdminReports) {
        const rows = await api.listAdminReports(status === 'reviewed' ? 'resolved' : status);
        setList(rows);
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

  async function markReviewed(id: string) {
    setBusyId(id);
    try {
      if (useMock) {
        mockDb.markHelpReviewed(id);
        setList(fromMock());
      } else if (api.reviewAdminReport) {
        await api.reviewAdminReport(id, 'resolved');
        await load();
      }
      toast.ok('ทำเครื่องหมายตรวจแล้ว');
    } catch (e) {
      notifyError(e);
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="admin-page">
      <AdminPageHeader
        title="รายงาน"
        desc={useMock ? 'จาก /help/report (mock)' : 'คิวจาก /help/report บน Supabase'}
      />
      <div className="admin-toolbar">
        <PillMenu value={status} options={OPTIONS} onChange={setStatus} ariaLabel="กรองสถานะรายงาน" />
        <span className="muted" style={{ fontSize: 12 }}>
          {loading ? 'กำลังโหลด…' : `${filtered.length} รายการ`}
        </span>
      </div>
      <div className="admin-list">
        {filtered.map((r) => {
          const open = r.status === 'open' || r.status === 'reviewing';
          return (
            <div key={r.id} className="admin-list-item">
              <div className="row-between">
                <div style={{ fontWeight: 700 }}>{r.subject}</div>
                <Badge kind={open ? 'note' : 'ok'}>{r.status === 'resolved' ? 'reviewed' : r.status}</Badge>
              </div>
              <div className="muted" style={{ fontSize: 12, marginTop: 4 }}>
                {r.category} · {r.email || r.reporter_name || '—'}
              </div>
              <p style={{ fontSize: 13, marginTop: 8, lineHeight: 1.5 }}>{r.detail}</p>
              {open && (
                <button
                  type="button"
                  className="btn btn-primary btn-sm mt-2"
                  disabled={busyId === r.id}
                  onClick={() => { void markReviewed(r.id); }}
                >
                  {busyId === r.id ? 'กำลังบันทึก…' : 'ทำเครื่องหมายตรวจแล้ว'}
                </button>
              )}
            </div>
          );
        })}
        {!loading && !filtered.length && <div className="admin-list-item muted">ยังไม่มีรายงาน</div>}
      </div>
    </div>
  );
}
