import { useCallback, useEffect, useMemo, useState } from 'react';
import { Badge } from '../../components/Badge';
import { AdminPageHeader } from '../../components/AdminModal';
import { IconBack, IconChevronRight, IconLock, IconRefresh } from '../../components/icons';
import { PageLoading } from '../../components/PageLoading';
import { Select } from '../../components/Select';
import { Switch } from '../../components/Switch';
import { SearchInput, TextInput } from '../../components/TextInput';
import { toast } from '../../components/Toast';
import type {
  AdminEmailLogRow,
  AdminEmailStatus,
  AdminEmailSummary,
  AdminEmailType,
} from '../../lib/api';
import { notifyCode, notifyError } from '../../lib/errors';
import { api } from '../../lib/supabase';

type Tab = 'history' | 'settings';

const TABS: Array<{ id: Tab; label: string }> = [
  { id: 'history', label: 'ประวัติการส่ง' },
  { id: 'settings', label: 'เปิด/ปิดการแจ้งเตือน' },
];

const PAGE_SIZE = 50;

const STATUS_OPTIONS: Array<{ value: AdminEmailStatus | 'all'; label: string }> = [
  { value: 'all', label: 'ทุกสถานะ' },
  { value: 'sent', label: 'ส่งแล้ว' },
  { value: 'failed', label: 'ส่งไม่สำเร็จ' },
  { value: 'queued', label: 'รอส่ง' },
  { value: 'sending', label: 'กำลังส่ง' },
  { value: 'skipped', label: 'ข้าม (ปิดการแจ้งเตือนไว้)' },
];

const CATEGORY_LABEL: Record<string, string> = {
  auth: 'เมลยืนยันตัวตน',
  payout: 'การถอน Diamond',
  topup: 'การเติม Gold',
  creator: 'ใบสมัคร Creator',
  free_coin: 'เหรียญฟรี',
};
const CATEGORY_ORDER = ['auth', 'payout', 'topup', 'creator', 'free_coin'];

const n = (v: number) => v.toLocaleString('th-TH');
const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString('th-TH') : '—');

/** วันที่ (YYYY-MM-DD, เวลาไทย) → ISO เริ่มวัน */
function startOfDayIso(d: string): string | undefined {
  if (!d) return undefined;
  const t = new Date(`${d}T00:00:00+07:00`);
  return Number.isNaN(t.getTime()) ? undefined : t.toISOString();
}

/** วันที่สิ้นสุด (รวมทั้งวัน) → ISO ต้นวันถัดไป (ขอบบนแบบไม่รวม) */
function endOfDayIso(d: string): string | undefined {
  if (!d) return undefined;
  const t = new Date(`${d}T00:00:00+07:00`);
  if (Number.isNaN(t.getTime())) return undefined;
  return new Date(t.getTime() + 24 * 3600 * 1000).toISOString();
}

function statusBadge(status: AdminEmailStatus) {
  switch (status) {
    case 'sent': return <Badge kind="ok">ส่งแล้ว</Badge>;
    case 'failed': return <Badge kind="danger">ส่งไม่สำเร็จ</Badge>;
    case 'sending': return <Badge kind="note">กำลังส่ง</Badge>;
    case 'skipped': return <Badge kind="note">ข้าม (ปิดไว้)</Badge>;
    default: return <Badge kind="note">รอส่ง</Badge>;
  }
}

export function AdminEmailsPage() {
  const [tab, setTab] = useState<Tab>('history');
  const [types, setTypes] = useState<AdminEmailType[]>([]);
  const [summary, setSummary] = useState<AdminEmailSummary | null>(null);
  const [rows, setRows] = useState<AdminEmailLogRow[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(0);
  const [loading, setLoading] = useState(true);
  const [busyKey, setBusyKey] = useState('');
  const [retrying, setRetrying] = useState('');

  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [typeFilter, setTypeFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState<AdminEmailStatus | 'all'>('all');
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');

  const from = useMemo(() => startOfDayIso(dateFrom), [dateFrom]);
  const to = useMemo(() => endOfDayIso(dateTo), [dateTo]);

  const loadTypes = useCallback(async () => {
    if (!api.adminListEmailTypes) {
      notifyCode('SYS-015');
      return;
    }
    try {
      setTypes(await api.adminListEmailTypes());
    } catch (e) {
      notifyError(e);
    }
  }, []);

  const loadHistory = useCallback(async () => {
    if (!api.adminEmailSummary || !api.adminListEmailLog) {
      notifyCode('SYS-015');
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const [s, list] = await Promise.all([
        api.adminEmailSummary({ from, to }),
        api.adminListEmailLog({
          from,
          to,
          type: typeFilter === 'all' ? '' : typeFilter,
          status: statusFilter === 'all' ? '' : statusFilter,
          search: query,
          limit: PAGE_SIZE,
          offset: page * PAGE_SIZE,
        }),
      ]);
      setSummary(s);
      setRows(list.rows);
      setTotal(list.total);
    } catch (e) {
      notifyError(e);
    } finally {
      setLoading(false);
    }
  }, [from, to, typeFilter, statusFilter, query, page]);

  useEffect(() => {
    void loadTypes();
  }, [loadTypes]);

  useEffect(() => {
    void loadHistory();
  }, [loadHistory]);

  // เปลี่ยนตัวกรอง → กลับหน้าแรก
  function resetPage<T>(setter: (v: T) => void) {
    return (v: T) => {
      setter(v);
      setPage(0);
    };
  }

  const typeOptions = useMemo(
    () => [
      { value: 'all', label: 'ทุกประเภท' },
      ...types.map((t) => ({ value: t.key, label: t.label })),
    ],
    [types],
  );

  const grouped = useMemo(() => {
    const map = new Map<string, AdminEmailType[]>();
    for (const t of types) {
      const list = map.get(t.category) ?? [];
      list.push(t);
      map.set(t.category, list);
    }
    const cats = [...map.keys()].sort((a, b) => {
      const ia = CATEGORY_ORDER.indexOf(a);
      const ib = CATEGORY_ORDER.indexOf(b);
      return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
    });
    return cats.map((c) => ({ category: c, items: map.get(c) ?? [] }));
  }, [types]);

  async function toggle(t: AdminEmailType, next: boolean) {
    if (!api.adminSetEmailTypeEnabled) {
      notifyCode('SYS-015');
      return;
    }
    if (t.locked && !next) {
      notifyCode('ADM-027');
      return;
    }
    setBusyKey(t.key);
    try {
      await api.adminSetEmailTypeEnabled(t.key, next);
      toast.ok(next ? `เปิดการส่ง "${t.label}" แล้ว` : `ปิดการส่ง "${t.label}" แล้ว (เหตุการณ์ต่อจากนี้จะไม่ส่งเมล)`);
      await loadTypes();
    } catch (e) {
      notifyError(e);
    } finally {
      setBusyKey('');
    }
  }

  async function retry(r: AdminEmailLogRow) {
    if (!api.adminRetryEmail) {
      notifyCode('SYS-015');
      return;
    }
    setRetrying(r.id);
    try {
      await api.adminRetryEmail(r.id);
      toast.ok('เข้าคิวส่งใหม่แล้ว ระบบจะส่งในรอบถัดไป');
      await loadHistory();
    } catch (e) {
      notifyError(e);
    } finally {
      setRetrying('');
    }
  }

  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const hasFilter = Boolean(dateFrom || dateTo || query || typeFilter !== 'all' || statusFilter !== 'all');

  function clearFilters() {
    setDateFrom('');
    setDateTo('');
    setTypeFilter('all');
    setStatusFilter('all');
    setSearch('');
    setQuery('');
    setPage(0);
  }

  return (
    <div className="admin-page">
      <AdminPageHeader
        title="เมลแจ้งเตือน"
        desc="ดูว่าส่งเมลไปแล้วกี่ฉบับ ส่งให้ใคร และเปิด/ปิดการแจ้งเตือนแต่ละเหตุการณ์ · ฟังก์ชันหลักปิดไม่ได้"
        action={(
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => { void loadHistory(); void loadTypes(); }}
          >
            <IconRefresh size={16} />
            <span>รีเฟรช</span>
          </button>
        )}
      />

      <div
        className="admin-topup-tabs"
        role="tablist"
        aria-label="หัวข้อเมลแจ้งเตือน"
        style={{ gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', marginBottom: 14 }}
      >
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            className={tab === t.id ? 'on' : undefined}
            onClick={() => setTab(t.id)}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === 'history' && (
        <>
          <div className="card" style={{ padding: 16, marginBottom: 14 }}>
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'flex-end' }}>
              <label style={{ display: 'grid', gap: 4, fontSize: 12 }}>
                <span className="muted">ตั้งแต่วันที่</span>
                <TextInput
                  type="date"
                  value={dateFrom}
                  max={dateTo || undefined}
                  onChange={(e) => resetPage(setDateFrom)(e.target.value)}
                  aria-label="กรองตั้งแต่วันที่"
                />
              </label>
              <label style={{ display: 'grid', gap: 4, fontSize: 12 }}>
                <span className="muted">ถึงวันที่</span>
                <TextInput
                  type="date"
                  value={dateTo}
                  min={dateFrom || undefined}
                  onChange={(e) => resetPage(setDateTo)(e.target.value)}
                  aria-label="กรองถึงวันที่"
                />
              </label>
              <div style={{ minWidth: 200 }}>
                <Select
                  value={typeFilter}
                  onChange={resetPage(setTypeFilter)}
                  options={typeOptions}
                  aria-label="กรองประเภทเมล"
                />
              </div>
              <div style={{ minWidth: 190 }}>
                <Select
                  value={statusFilter}
                  onChange={resetPage(setStatusFilter)}
                  options={STATUS_OPTIONS}
                  aria-label="กรองสถานะการส่ง"
                />
              </div>
              {hasFilter && (
                <button type="button" className="btn btn-ghost btn-sm" onClick={clearFilters}>
                  ล้างตัวกรอง
                </button>
              )}
            </div>
            <form
              style={{ marginTop: 12, maxWidth: 460 }}
              onSubmit={(e) => { e.preventDefault(); setQuery(search.trim()); setPage(0); }}
            >
              <SearchInput
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                onClear={() => { setSearch(''); setQuery(''); setPage(0); }}
                placeholder="ค้นหาชื่อหรืออีเมลผู้รับ แล้วกด Enter"
                aria-label="ค้นหาผู้รับเมล"
              />
            </form>
          </div>

          {loading && !summary ? (
            <PageLoading label="กำลังโหลดประวัติเมล…" />
          ) : (
            <>
              {summary && (
                <>
                  <div className="stat-grid admin-stat-4" style={{ marginBottom: 14 }}>
                    <div className="card stat">
                      <div className="lbl">ส่งทั้งหมด (ตามช่วงวันที่)</div>
                      <div className="val">{n(summary.total)}</div>
                      <div className="sub">ผู้รับไม่ซ้ำ {n(summary.unique_recipients)} อีเมล</div>
                    </div>
                    <div className="card stat">
                      <div className="lbl">ส่งสำเร็จ</div>
                      <div className="val">{n(summary.sent)}</div>
                    </div>
                    <div className="card stat">
                      <div className="lbl">ส่งไม่สำเร็จ</div>
                      <div className="val">{n(summary.failed)}</div>
                      <div className="sub">กด “ส่งซ้ำ” ในตารางได้</div>
                    </div>
                    <div className="card stat">
                      <div className="lbl">รอส่ง / ข้าม</div>
                      <div className="val">{n(summary.queued)} / {n(summary.skipped)}</div>
                      <div className="sub">ข้าม = ปิดการแจ้งเตือนประเภทนั้นไว้</div>
                    </div>
                  </div>

                  {summary.by_type.length > 0 && (
                    <div className="card admin-table-card" style={{ marginBottom: 14 }}>
                      <table className="admin-table">
                        <thead>
                          <tr>
                            <th>ประเภท</th>
                            <th style={{ textAlign: 'right' }}>ทั้งหมด</th>
                            <th style={{ textAlign: 'right' }}>สำเร็จ</th>
                            <th style={{ textAlign: 'right' }}>ล้มเหลว</th>
                            <th style={{ textAlign: 'right' }}>ข้าม</th>
                          </tr>
                        </thead>
                        <tbody>
                          {summary.by_type.map((t) => (
                            <tr key={t.type_key}>
                              <td>{t.label}</td>
                              <td style={{ textAlign: 'right' }}>{n(t.total)}</td>
                              <td style={{ textAlign: 'right' }}>{n(t.sent)}</td>
                              <td style={{ textAlign: 'right' }}>{n(t.failed)}</td>
                              <td style={{ textAlign: 'right' }}>{n(t.skipped)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </>
              )}

              <div className="card admin-table-card">
                <table className="admin-table">
                  <thead>
                    <tr>
                      <th>เวลา</th>
                      <th>ผู้รับ</th>
                      <th>ประเภท</th>
                      <th>หัวข้อ</th>
                      <th>สถานะ</th>
                      <th style={{ textAlign: 'right' }}>ลองส่ง</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((r) => (
                      <tr key={r.id}>
                        <td className="muted" style={{ fontSize: 12, whiteSpace: 'nowrap' }}>
                          {when(r.created_at)}
                          {r.sent_at && <div>ส่งเมื่อ {when(r.sent_at)}</div>}
                        </td>
                        <td>
                          <div style={{ fontWeight: 600 }}>{r.recipient_name || '—'}</div>
                          <div className="muted" style={{ fontSize: 12 }}>{r.recipient_email}</div>
                        </td>
                        <td>{r.type_label}</td>
                        <td style={{ fontSize: 12 }}>{r.subject || '—'}</td>
                        <td>
                          {statusBadge(r.status)}
                          {r.status === 'failed' && r.last_error && (
                            <div className="muted" style={{ fontSize: 11, marginTop: 4 }}>{r.last_error}</div>
                          )}
                        </td>
                        <td style={{ textAlign: 'right' }}>{r.attempts}</td>
                        <td>
                          {r.status === 'failed' && !r.type_key.startsWith('auth.') && (
                            <button
                              type="button"
                              className="btn btn-ghost btn-sm"
                              disabled={retrying === r.id}
                              onClick={() => void retry(r)}
                            >
                              {retrying === r.id ? 'กำลังส่ง…' : 'ส่งซ้ำ'}
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                    {!rows.length && (
                      <tr>
                        <td colSpan={7} className="muted" style={{ padding: 20 }}>
                          {hasFilter ? 'ไม่พบรายการตามตัวกรอง' : 'ยังไม่มีการส่งเมล'}
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>

              <div className="row-between" style={{ marginTop: 12, gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
                <span className="muted" style={{ fontSize: 13 }}>
                  ทั้งหมด {n(total)} รายการ · หน้า {n(page + 1)} / {n(pages)}
                </span>
                <div style={{ display: 'flex', gap: 8 }}>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    disabled={page <= 0 || loading}
                    onClick={() => setPage((p) => Math.max(0, p - 1))}
                  >
                    <IconBack size={16} />
                    <span>ก่อนหน้า</span>
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    disabled={page + 1 >= pages || loading}
                    onClick={() => setPage((p) => p + 1)}
                  >
                    <span>ถัดไป</span>
                    <IconChevronRight size={16} />
                  </button>
                </div>
              </div>
            </>
          )}
        </>
      )}

      {tab === 'settings' && (
        <>
          <div className="card" style={{ padding: 16, marginBottom: 14 }}>
            <p className="muted" style={{ margin: 0, fontSize: 13, lineHeight: 1.7 }}>
              ปิดประเภทไหน เหตุการณ์ที่เกิด<strong>หลังจากนี้</strong>จะไม่ถูกส่งเมล (ยังเห็นในประวัติเป็น “ข้าม”)
              ส่วนรายการที่ยืนยันตัวตนและฟังก์ชันหลักด้านการเงิน/ใบสมัคร Creator มีไอคอนกุญแจ — <strong>ปิดไม่ได้</strong>
              เพื่อไม่ให้ผู้ใช้พลาดข้อมูลสำคัญ
            </p>
          </div>

          {!types.length ? (
            <PageLoading label="กำลังโหลดรายการเมล…" />
          ) : (
            grouped.map((g) => (
              <div key={g.category} className="card" style={{ padding: 16, marginBottom: 14 }}>
                <h3 style={{ margin: '0 0 8px', fontSize: 15 }}>{CATEGORY_LABEL[g.category] ?? g.category}</h3>
                <div>
                  {g.items.map((t) => (
                    <div
                      key={t.key}
                      className="row-between"
                      style={{ gap: 12, padding: '10px 0', borderTop: '1px solid var(--border)', alignItems: 'center' }}
                    >
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontWeight: 600, display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                          {t.label}
                          {t.locked && (
                            <Badge kind="lock">
                              <IconLock size={12} />
                              <span> ฟังก์ชันหลัก · ปิดไม่ได้</span>
                            </Badge>
                          )}
                        </div>
                        <div className="muted" style={{ fontSize: 12, marginTop: 2 }}>{t.description}</div>
                      </div>
                      <Switch
                        checked={t.enabled}
                        disabled={t.locked || busyKey === t.key}
                        onChange={(next) => void toggle(t, next)}
                        aria-label={`${t.enabled ? 'ปิด' : 'เปิด'}การส่งเมล ${t.label}`}
                      />
                    </div>
                  ))}
                </div>
              </div>
            ))
          )}
        </>
      )}
    </div>
  );
}
