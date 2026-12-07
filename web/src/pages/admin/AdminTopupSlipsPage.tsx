import { useEffect, useState } from 'react';
import { Badge } from '../../components/Badge';
import { AdminPageHeader } from '../../components/AdminModal';
import { ImageLightbox } from '../../components/ImageLightbox';
import { PageLoading } from '../../components/PageLoading';
import { Select } from '../../components/Select';
import { toast } from '../../components/Toast';
import { IconImage } from '../../components/icons';
import type { AdminTopupSlipRow } from '../../lib/api';
import { notifyCode, notifyError } from '../../lib/errors';
import { api } from '../../lib/supabase';

type StatusFilter = 'new' | 'reviewed' | 'all';

const FILTER_OPTIONS: Array<{ value: StatusFilter; label: string }> = [
  { value: 'new', label: 'ยังไม่ตรวจ' },
  { value: 'reviewed', label: 'ตรวจแล้ว' },
  { value: 'all', label: 'ทั้งหมด' },
];

function paymentBadge(status: string) {
  if (status === 'successful') return <Badge kind="ok">Gold เข้าแล้ว</Badge>;
  if (status === 'pending') return <Badge kind="note">รอชำระ</Badge>;
  if (status === 'failed' || status === 'expired') return <Badge kind="danger">{status === 'failed' ? 'ล้มเหลว' : 'หมดอายุ'}</Badge>;
  return <Badge kind="note">{status || '—'}</Badge>;
}

export function AdminTopupSlipsPage() {
  const [rows, setRows] = useState<AdminTopupSlipRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<StatusFilter>('new');
  const [viewing, setViewing] = useState<{ src: string; alt: string } | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  async function load(next: StatusFilter = filter) {
    if (!api.adminListTopupSlips) {
      notifyCode('SYS-015');
      setRows([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      setRows(await api.adminListTopupSlips({ status: next === 'all' ? '' : next, limit: 200 }));
    } catch (e) {
      setRows([]);
      notifyError(e);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load(filter);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reload only when the filter changes
  }, [filter]);

  async function openSlip(r: AdminTopupSlipRow) {
    if (!api.adminTopupSlipUrl) {
      notifyCode('SYS-015');
      return;
    }
    setBusyId(r.id);
    try {
      const src = await api.adminTopupSlipUrl(r.storage_path);
      setViewing({ src, alt: `สลิปของ ${r.display_name || r.email || r.user_id.slice(0, 8)}` });
    } catch (e) {
      notifyError(e);
    } finally {
      setBusyId(null);
    }
  }

  async function markReviewed(r: AdminTopupSlipRow) {
    if (!api.adminReviewTopupSlip) {
      notifyCode('SYS-015');
      return;
    }
    setBusyId(r.id);
    try {
      await api.adminReviewTopupSlip(r.id);
      toast.ok('ทำเครื่องหมายว่าตรวจแล้ว');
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
        title="สลิปเติมเงิน"
        desc="สลิปที่ผู้ใช้แนบไว้เป็นหลักฐาน · สลิปไม่ทำให้ Gold เข้าอัตโนมัติ ให้ตรวจสถานะรายการชำระใน Stripe Dashboard ก่อน"
        action={(
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <Select
              value={filter}
              onChange={setFilter}
              options={FILTER_OPTIONS}
              aria-label="กรองสถานะสลิป"
            />
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => void load()}>
              รีเฟรช
            </button>
          </div>
        )}
      />

      {loading ? (
        <PageLoading label="กำลังโหลดสลิป…" />
      ) : (
        <div className="card admin-table-card">
          <table className="admin-table">
            <thead>
              <tr>
                <th>ผู้ใช้</th>
                <th>รายการชำระ</th>
                <th>หมายเหตุจากผู้ใช้</th>
                <th>เวลาที่ส่ง</th>
                <th style={{ textAlign: 'right' }}>การทำงาน</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td>
                    <div style={{ fontWeight: 600 }}>{r.display_name || r.email || r.user_id.slice(0, 8)}</div>
                    <div className="muted" style={{ fontSize: 12 }}>{r.email || '—'}</div>
                  </td>
                  <td>
                    <div style={{ fontWeight: 600 }}>
                      {r.pack_name || '—'} · {r.amount_thb.toLocaleString('th-TH')} บาท
                    </div>
                    <div className="muted" style={{ fontSize: 11, marginBottom: 4 }}>
                      {r.charge_id || (r.payment_id ? r.payment_id.slice(0, 8) : '—')}
                    </div>
                    {paymentBadge(r.payment_status)}
                  </td>
                  <td style={{ maxWidth: 260, fontSize: 13 }}>{r.note || <span className="muted">—</span>}</td>
                  <td className="muted" style={{ fontSize: 12 }}>
                    {r.created_at ? new Date(r.created_at).toLocaleString('th-TH') : '—'}
                    {r.status === 'reviewed' && (
                      <div><Badge kind="ok">ตรวจแล้ว</Badge></div>
                    )}
                  </td>
                  <td style={{ textAlign: 'right' }}>
                    <div style={{ display: 'inline-flex', gap: 6 }}>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        disabled={busyId === r.id}
                        onClick={() => void openSlip(r)}
                      >
                        <IconImage size={16} />
                        <span>ดูสลิป</span>
                      </button>
                      {r.status === 'new' && (
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          disabled={busyId === r.id}
                          onClick={() => void markReviewed(r)}
                        >
                          ตรวจแล้ว
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
              {!rows.length && (
                <tr>
                  <td colSpan={5} className="muted" style={{ padding: 20 }}>
                    {filter === 'new' ? 'ไม่มีสลิปที่รอตรวจ' : 'ยังไม่มีสลิปในรายการนี้'}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      <ImageLightbox
        open={Boolean(viewing)}
        src={viewing?.src ?? null}
        alt={viewing?.alt ?? ''}
        onClose={() => setViewing(null)}
      />
    </div>
  );
}

