import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Badge } from '../../components/Badge';
import { AdminPageHeader } from '../../components/AdminModal';
import { PillMenu } from '../../components/PillMenu';
import { SearchInput } from '../../components/TextInput';
import { PageLoading } from '../../components/PageLoading';
import { useApp } from '../../context/AppContext';
import type { AdminActivityRow } from '../../lib/api';
import { api, isMockMode } from '../../lib/supabase';
import { notifyError } from '../../lib/errors';

type FilterAction = 'all' | string;

const ACTION_OPTIONS: { value: FilterAction; label: string }[] = [
  { value: 'all', label: 'ทุกประเภท' },
  { value: 'ADMIN_WORK_STATUS', label: 'สถานะเรื่อง' },
  { value: 'ADMIN_AUTHOR_STATUS', label: 'สถานะ Creator' },
  { value: 'ADMIN_AUTHOR_REVOKE', label: 'ถอดสิทธิ์ Creator' },
  { value: 'ADMIN_AUTHOR_REVIEW', label: 'รีวิว Creator' },
  { value: 'ADMIN_GRANT_GOLD', label: 'เติม Gold' },
  { value: 'ADMIN_REVIEW_REPORT', label: 'รายงาน' },
  { value: 'ADMIN_REVIEW_TAKEDOWN', label: 'Takedown' },
  { value: 'ADMIN_APPROVE_WORK', label: 'อนุมัติเรื่อง' },
  { value: 'ADMIN_REJECT_WORK', label: 'ส่งกลับเรื่อง' },
  // mock-friendly filters
  { value: 'work_status', label: 'เปลี่ยนสถานะ (mock)' },
  { value: 'author_review', label: 'จัดการ Creator (mock)' },
  { value: 'work_create', label: 'สร้างเรื่อง (mock)' },
  { value: 'chapter_create', label: 'สร้างตอน (mock)' },
];

function actionBadgeKind(action: string): 'ok' | 'note' | 'danger' | 'ex' {
  const a = action.toUpperCase();
  if (a.includes('TAKEDOWN') || a.includes('SUSPEND') || a.includes('REJECT') || a.includes('STATUS')) return 'danger';
  if (a.includes('AUTHOR') || a.includes('REVIEW') || a.includes('REPORT')) return 'note';
  if (a.includes('CHAPTER') || a.includes('GRANT')) return 'ex';
  return 'ok';
}

function actionLabel(action: string): string {
  return ACTION_OPTIONS.find((o) => o.value === action)?.label ?? action.replace(/^ADMIN_/, '').replace(/_/g, ' ');
}

export function AdminActivityPage() {
  const { isMock } = useApp();
  const useMock = isMock || isMockMode;
  const [q, setQ] = useState('');
  const [action, setAction] = useState<FilterAction>('all');
  const [rows, setRows] = useState<AdminActivityRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    const load = api.listAdminActivity
      ? api.listAdminActivity({
          q: q.trim() || undefined,
          action: action === 'all' ? undefined : action,
          limit: 200,
        })
      : Promise.resolve([] as AdminActivityRow[]);
    load
      .then((list) => {
        if (!cancelled) setRows(list);
      })
      .catch((e) => {
        if (!cancelled) {
          setRows([]);
          notifyError(e);
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => { cancelled = true; };
  }, [q, action, tick, useMock]);

  function linkFor(e: AdminActivityRow) {
    if (e.target_table === 'authors' || e.target_table === 'author') {
      return e.target_id ? `/admin/authors/${e.target_id}` : '/admin/authors';
    }
    if (e.work_id || e.target_table === 'works' || e.target_table === 'work' || e.target_table === 'chapters') {
      return '/admin/works';
    }
    return '/admin';
  }

  return (
    <div className="admin-page">
      <AdminPageHeader
        title="บันทึกอัปเดต"
        desc={useMock ? 'กิจกรรมจาก mock store' : 'จาก audit_log บน Supabase'}
        action={(
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setTick((n) => n + 1)}>
            รีเฟรช
          </button>
        )}
      />
      <div className="admin-toolbar">
        <SearchInput
          variant="pill"
          size="sm"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onClear={() => setQ('')}
          placeholder="ค้นหา"
          aria-label="ค้นหา"
        />
        <PillMenu value={action} options={ACTION_OPTIONS} onChange={setAction} ariaLabel="กรองประเภท" />
        <span className="muted" style={{ fontSize: 12 }}>{rows.length} รายการ</span>
      </div>
      <div className="admin-list">
        {loading && (
          <div className="admin-list-item">
            <PageLoading variant="inline" label="กำลังโหลดบันทึก…" />
          </div>
        )}
        {!loading && rows.map((e) => (
          <Link key={e.id} to={linkFor(e)} className="admin-list-item" style={{ display: 'block', textDecoration: 'none', color: 'inherit' }}>
            <div className="row-between">
              <div style={{ fontWeight: 700 }}>{e.summary}</div>
              <Badge kind={actionBadgeKind(e.action)}>{actionLabel(e.action)}</Badge>
            </div>
            <div className="muted" style={{ fontSize: 12, marginTop: 4 }}>
              {e.actor_name} · {new Date(e.created_at).toLocaleString('th-TH')}
            </div>
          </Link>
        ))}
        {!loading && !rows.length && <div className="admin-list-item muted">ยังไม่มีบันทึก</div>}
      </div>
    </div>
  );
}
