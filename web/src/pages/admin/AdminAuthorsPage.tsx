import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Badge } from '../../components/Badge';
import { AdminModal, AdminPageHeader } from '../../components/AdminModal';
import {
  DateRangePicker,
  inDateRange,
  type DateRangeValue,
} from '../../components/DateRangePicker';
import { PillMenu } from '../../components/PillMenu';
import { IconBack, IconChevronRight, IconX } from '../../components/icons';
import { SearchInput, TextInput } from '../../components/TextInput';
import { api } from '../../lib/supabase';
import type { AuthorRecord, AuthorStatus } from '../../lib/types';

import { toast } from '../../components/Toast';
import { PageLoading } from '../../components/PageLoading';
import { notifyError, notifyCode } from '../../lib/errors';

type AuthorFilter = 'all' | AuthorStatus;

const PAGE_SIZE = 10;

const AUTHOR_STATUS_OPTIONS: { value: AuthorFilter; label: string }[] = [
  { value: 'all', label: 'ทุกสถานะ' },
  { value: 'pending', label: 'รอตรวจ' },
  { value: 'approved', label: 'อนุมัติแล้ว' },
  { value: 'rejected', label: 'ไม่อนุมัติ' },
  { value: 'suspended', label: 'ระงับ' },
];

function statusBadgeKind(status: AuthorStatus): 'ok' | 'note' | 'danger' {
  if (status === 'approved') return 'ok';
  if (status === 'pending') return 'note';
  return 'danger';
}

function statusLabel(status: AuthorStatus): string {
  if (status === 'approved') return 'อนุมัติแล้ว';
  if (status === 'pending') return 'รอตรวจ';
  if (status === 'rejected') return 'ไม่อนุมัติ';
  if (status === 'suspended') return 'ระงับ';
  return status;
}

export function AdminAuthorsPage() {
  const [list, setList] = useState<AuthorRecord[]>([]);
  const [selected, setSelected] = useState<AuthorRecord | null>(null);
  const [rejectReason, setRejectReason] = useState('เอกสารไม่ครบถ้วน กรุณาสมัครใหม่');
  const [suspendReason, setSuspendReason] = useState('ระงับโดยแอดมิน · ตรวจพฤติกรรม/เอกสาร');
  const [revokeReason, setRevokeReason] = useState('ถอดสิทธิ์ Creator โดยแอดมิน · ให้สมัครใหม่ในฐานะนักอ่าน');
  const [status, setStatus] = useState<AuthorFilter>('all');
  const [q, setQ] = useState('');
  const [createdRange, setCreatedRange] = useState<DateRangeValue>({ from: null, to: null });
  const [page, setPage] = useState(0);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);

  async function reload() {
    setLoading(true);
    try {
      setList(await api.listAuthors('all'));
    } catch (e) {
      notifyError(e);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void reload();
  }, []);

  const filtered = useMemo(() => {
    const hay = q.trim().toLowerCase();
    const hasRange = !!(createdRange.from || createdRange.to);
    return list.filter((a) => {
      if (status !== 'all' && a.status !== status) return false;
      if (hasRange && !inDateRange(a.created_at, createdRange)) return false;
      if (!hay) return true;
      return `${a.display_name} ${a.marketing_code ?? ''} ${a.portfolio_url ?? ''} ${a.user_id} ${a.id}`
        .toLowerCase()
        .includes(hay);
    });
  }, [list, status, q, createdRange]);

  const pages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, pages - 1);
  const pageRows = filtered.slice(safePage * PAGE_SIZE, safePage * PAGE_SIZE + PAGE_SIZE);

  useEffect(() => {
    setPage(0);
  }, [status, q, createdRange]);

  async function approve(id: string) {
    setBusy(true);
    try {
      await api.reviewAuthor(id, 'approved', 'อนุมัติโดยแอดมินหลังตรวจใบสมัคร');
      toast.ok('อนุมัติ Creator แล้ว');
      setSelected(null);
      await reload();
    } catch (e) {
      notifyError(e);
    } finally {
      setBusy(false);
    }
  }

  async function reject(id: string) {
    setBusy(true);
    try {
      await api.reviewAuthor(id, 'rejected', rejectReason.trim() || 'ไม่อนุมัติโดยแอดมิน');
      toast.ok('ปฏิเสธใบสมัครแล้ว');
      setSelected(null);
      setRejectReason('เอกสารไม่ครบถ้วน กรุณาสมัครใหม่');
      await reload();
    } catch (e) {
      notifyError(e);
    } finally {
      setBusy(false);
    }
  }

  async function suspend(id: string) {
    if (!api.setAuthorStatus) {
      notifyCode('SYS-015');
      return;
    }
    setBusy(true);
    try {
      await api.setAuthorStatus(id, 'suspended', suspendReason.trim());
      toast.ok('ระงับ Creator แล้ว · ผลงานที่เผยแพร่จะถูกซ่อน');
      setSelected(null);
      await reload();
    } catch (e) {
      notifyError(e);
    } finally {
      setBusy(false);
    }
  }

  async function revoke(id: string) {
    if (!api.revokeCreator) {
      notifyCode('SYS-015');
      return;
    }
    setBusy(true);
    try {
      await api.revokeCreator(id, revokeReason.trim());
      toast.ok('ถอดสิทธิ์ Creator แล้ว · กลับเป็นนักอ่านและสมัครใหม่ได้');
      setSelected(null);
      await reload();
    } catch (e) {
      notifyError(e);
    } finally {
      setBusy(false);
    }
  }

  async function reactivate(id: string) {
    if (!api.setAuthorStatus) {
      notifyCode('SYS-015');
      return;
    }
    setBusy(true);
    try {
      await api.setAuthorStatus(id, 'approved', 'เปิดใช้งานอีกครั้งโดยแอดมิน');
      toast.ok('เปิดใช้งาน Creator แล้ว');
      setSelected(null);
      await reload();
    } catch (e) {
      notifyError(e);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="admin-page">
      <AdminPageHeader
        title="จัดการ Creator"
        desc="อนุมัติ / ปฏิเสธ / ระงับ / ถอดสิทธิ์ให้สมัครใหม่"
        action={(
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => { void reload(); }}>
            รีเฟรช
          </button>
        )}
      />

      <div className="card admin-table-card has-menus" style={{ marginTop: 14 }}>
        <div className="admin-table-toolbar" style={{ display: 'flex', gap: 10, marginBottom: 12, flexWrap: 'wrap', alignItems: 'center' }}>
          <SearchInput
            variant="pill"
            size="sm"
            placeholder="ค้นหาชื่อ / รหัสแนะนำ"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onClear={() => setQ('')}
            aria-label="ค้นหา Creator"
            shellClassName="admin-users-search"
          />
          <PillMenu
            value={status}
            options={AUTHOR_STATUS_OPTIONS}
            onChange={(v) => { setStatus(v); setPage(0); }}
            ariaLabel="กรองสถานะ Creator"
          />
          <DateRangePicker
            value={createdRange}
            onChange={(v) => { setCreatedRange(v); setPage(0); }}
            aria-label="กรองตามวันสมัคร"
          />
          {(createdRange.from || createdRange.to) && (
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => { setCreatedRange({ from: null, to: null }); setPage(0); }}
              aria-label="ล้างช่วงวันที่"
            >
              <IconX size={14} />
              <span>ล้างวันที่</span>
            </button>
          )}
          <span className="muted" style={{ fontSize: 12 }}>
            {filtered.length} รายการ
            {filtered.length > PAGE_SIZE ? ` · หน้า ${safePage + 1}/${pages}` : ''}
          </span>
        </div>

        {loading ? (
          <PageLoading variant="inline" label="กำลังโหลด Creator…" />
        ) : (
          <>
          <div className="admin-table-scroll">
          <table className="admin-table">
            <thead>
              <tr>
                <th>Creator</th>
                <th>สถานะ</th>
                <th>วันสมัคร</th>
                <th>รหัสแนะนำ</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {pageRows.map((a) => (
                <tr key={a.id}>
                  <td>
                    <button
                      type="button"
                      className="admin-linkish"
                      onClick={() => setSelected(a)}
                      style={{ textAlign: 'left' }}
                    >
                      <div style={{ fontWeight: 700 }}>{a.display_name}</div>
                      <div className="muted" style={{ fontSize: 12 }}>user {a.user_id.slice(0, 8)}…</div>
                    </button>
                    {a.portfolio_url ? (
                      <div className="muted" style={{ fontSize: 11, marginTop: 2, maxWidth: 220, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {a.portfolio_url}
                      </div>
                    ) : null}
                  </td>
                  <td>
                    <Badge kind={statusBadgeKind(a.status)}>{statusLabel(a.status)}</Badge>
                  </td>
                  <td className="muted" style={{ fontSize: 12 }}>
                    {a.created_at ? a.created_at.slice(0, 10) : '—'}
                  </td>
                  <td className="muted" style={{ fontSize: 12 }}>
                    {a.marketing_code || '—'}
                  </td>
                  <td>
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                      <Link to={`/admin/authors/${a.id}`} className="btn btn-ghost btn-sm">ดูเรื่อง</Link>
                      {a.status === 'pending' && (
                        <>
                          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setSelected(a)}>ตรวจ</button>
                          <button type="button" className="btn btn-primary btn-sm" disabled={busy} onClick={() => { void approve(a.id); }}>อนุมัติ</button>
                          <button type="button" className="btn btn-danger btn-sm" onClick={() => setSelected(a)}>ปฏิเสธ…</button>
                        </>
                      )}
                      {a.status === 'approved' && (
                        <button type="button" className="btn btn-danger btn-sm" onClick={() => setSelected(a)}>จัดการ…</button>
                      )}
                      {a.status === 'suspended' && (
                        <>
                          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setSelected(a)}>จัดการ…</button>
                          <button type="button" className="btn btn-primary btn-sm" disabled={busy} onClick={() => { void reactivate(a.id); }}>
                            เปิดใช้งาน
                          </button>
                        </>
                      )}
                      {a.status === 'rejected' && (
                        <button type="button" className="btn btn-primary btn-sm" disabled={busy} onClick={() => { void reactivate(a.id); }}>
                          เปิดใช้งาน
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
              {!pageRows.length && (
                <tr>
                  <td colSpan={5} className="muted" style={{ textAlign: 'center', padding: 24 }}>
                    ยังไม่มีใบสมัคร
                  </td>
                </tr>
              )}
            </tbody>
          </table>
          </div>
          {filtered.length > PAGE_SIZE && (
            <div className="row-between" style={{ marginTop: 12, gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
              <span className="muted" style={{ fontSize: 13 }}>
                ทั้งหมด {filtered.length} รายการ · หน้า {safePage + 1} / {pages}
              </span>
              <div style={{ display: 'flex', gap: 8 }}>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  disabled={safePage <= 0}
                  onClick={() => setPage(safePage - 1)}
                >
                  <IconBack size={16} />
                  <span>ก่อนหน้า</span>
                </button>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  disabled={safePage + 1 >= pages}
                  onClick={() => setPage(safePage + 1)}
                >
                  <span>ถัดไป</span>
                  <IconChevronRight size={16} />
                </button>
              </div>
            </div>
          )}
          </>
        )}
      </div>

      <AdminModal
        open={!!selected}
        title={selected ? `ใบสมัคร · ${selected.display_name}` : ''}
        onClose={() => setSelected(null)}
      >
        {selected && (
          <div className="admin-detail">
            <div className="admin-detail-grid">
              <div>
                <div className="muted" style={{ fontSize: 12 }}>นามปากกา</div>
                <div>{selected.display_name}</div>
              </div>
              <div>
                <div className="muted" style={{ fontSize: 12 }}>สถานะ</div>
                <Badge kind={statusBadgeKind(selected.status)}>
                  {statusLabel(selected.status)}
                </Badge>
              </div>
              <div>
                <div className="muted" style={{ fontSize: 12 }}>วันสมัคร</div>
                <div style={{ fontSize: 13 }}>{selected.created_at?.slice(0, 10) || '—'}</div>
              </div>
              <div>
                <div className="muted" style={{ fontSize: 12 }}>รหัสแนะนำ (ดีลเริ่มต้น)</div>
                <div>{selected.marketing_code || '—'}</div>
              </div>
              <div>
                <div className="muted" style={{ fontSize: 12 }}>Author ID</div>
                <div style={{ fontSize: 12 }}>{selected.id}</div>
              </div>
              <div>
                <div className="muted" style={{ fontSize: 12 }}>User ID</div>
                <div style={{ fontSize: 12 }}>{selected.user_id}</div>
              </div>
            </div>
            {selected.portfolio_url && (
              <div style={{ marginTop: 10 }}>
                <div className="muted" style={{ fontSize: 12 }}>ลิงก์เพจ</div>
                <a
                  href={selected.portfolio_url}
                  target="_blank"
                  rel="noreferrer"
                  className="writer-text-link"
                  style={{ wordBreak: 'break-all' }}
                >
                  {selected.portfolio_url}
                </a>
              </div>
            )}
            {selected.reject_reason && (
              <p className="muted" style={{ fontSize: 13, marginTop: 8 }}>เหตุผลก่อนหน้า: {selected.reject_reason}</p>
            )}
            {selected.status === 'pending' && (
              <>
                <div style={{ marginTop: 12 }}>
                  <div className="muted" style={{ fontSize: 12, marginBottom: 4 }}>เหตุผลถ้าปฏิเสธ</div>
                  <TextInput
                    value={rejectReason}
                    onChange={(e) => setRejectReason(e.target.value)}
                    aria-label="เหตุผลถ้าปฏิเสธ"
                  />
                </div>
                <div className="admin-modal-actions">
                  <button type="button" className="btn btn-ghost" onClick={() => setSelected(null)}>ปิด</button>
                  <button type="button" className="btn btn-danger" disabled={busy} onClick={() => { void reject(selected.id); }}>ปฏิเสธ</button>
                  <button type="button" className="btn btn-primary" disabled={busy} onClick={() => { void approve(selected.id); }}>อนุมัติ</button>
                </div>
              </>
            )}
            {selected.status === 'approved' && (
              <>
                <div style={{ marginTop: 12 }}>
                  <div className="muted" style={{ fontSize: 12, marginBottom: 4 }}>เหตุผล (ระงับ / ถอดสิทธิ์)</div>
                  <TextInput
                    value={suspendReason}
                    onChange={(e) => {
                      setSuspendReason(e.target.value);
                      setRevokeReason(e.target.value);
                    }}
                    aria-label="เหตุผลที่ระงับหรือถอดสิทธิ์"
                  />
                </div>
                <p className="muted" style={{ fontSize: 12, marginTop: 8, lineHeight: 1.45 }}>
                  ระงับ = พักสิทธิ์ชั่วคราว · ถอดสิทธิ์ = กลับเป็นนักอ่านและต้องสมัครใหม่
                </p>
                <div className="admin-modal-actions">
                  <button type="button" className="btn btn-ghost" onClick={() => setSelected(null)}>ปิด</button>
                  <button type="button" className="btn btn-danger" disabled={busy} onClick={() => { void suspend(selected.id); }}>
                    ระงับ
                  </button>
                  <button type="button" className="btn btn-danger" disabled={busy} onClick={() => { void revoke(selected.id); }}>
                    ถอดสิทธิ์ · ให้สมัครใหม่
                  </button>
                </div>
              </>
            )}
            {selected.status === 'suspended' && (
              <>
                <div style={{ marginTop: 12 }}>
                  <div className="muted" style={{ fontSize: 12, marginBottom: 4 }}>เหตุผลถ้าถอดสิทธิ์</div>
                  <TextInput
                    value={revokeReason}
                    onChange={(e) => setRevokeReason(e.target.value)}
                    aria-label="เหตุผลที่ถอดสิทธิ์"
                  />
                </div>
                <div className="admin-modal-actions">
                  <button type="button" className="btn btn-ghost" onClick={() => setSelected(null)}>ปิด</button>
                  <button type="button" className="btn btn-danger" disabled={busy} onClick={() => { void revoke(selected.id); }}>
                    ถอดสิทธิ์ · ให้สมัครใหม่
                  </button>
                  <button type="button" className="btn btn-primary" disabled={busy} onClick={() => { void reactivate(selected.id); }}>
                    เปิดใช้งานอีกครั้ง
                  </button>
                </div>
              </>
            )}
            {selected.status === 'rejected' && (
              <div className="admin-modal-actions">
                <button type="button" className="btn btn-ghost" onClick={() => setSelected(null)}>ปิด</button>
                <button type="button" className="btn btn-primary" disabled={busy} onClick={() => { void reactivate(selected.id); }}>
                  เปิดใช้งานอีกครั้ง
                </button>
              </div>
            )}
          </div>
        )}
      </AdminModal>
    </div>
  );
}
