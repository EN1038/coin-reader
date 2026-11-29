import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Badge } from '../../components/Badge';
import { AdminPageHeader } from '../../components/AdminModal';
import { PageLoading } from '../../components/PageLoading';
import { toast } from '../../components/Toast';
import { useApp, errMessage } from '../../context/AppContext';
import type { AdminPaymentRow } from '../../lib/api';
import { api, isMockMode } from '../../lib/supabase';

export function AdminRefundsPage() {
  const { isMock } = useApp();
  const [rows, setRows] = useState<AdminPaymentRow[]>([]);
  const [loading, setLoading] = useState(true);

  async function load() {
    if (!api.adminListPayments) {
      toast.error('API payments ยังไม่พร้อม — รัน migration 0079');
      setRows([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      setRows(await api.adminListPayments(200));
    } catch (e) {
      setRows([]);
      toast.error(errMessage(e));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  if (loading) {
    return (
      <div className="admin-page">
        <AdminPageHeader title="คืนเงิน" desc="กำลังโหลด…" />
        <PageLoading label="กำลังโหลดประวัติชำระ…" />
      </div>
    );
  }

  return (
    <div className="admin-page">
      <AdminPageHeader
        title="คืนเงิน / ประวัติชำระ"
        desc={isMock || isMockMode
          ? 'mock · รายการเติมที่เกี่ยวข้อง'
          : 'รายการจาก mock_payments จริง · soft-launch ยังไม่มี gateway refund'}
        action={(
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => void load()}>
            รีเฟรช
          </button>
        )}
      />

      <div
        className="card"
        style={{
          background: 'var(--danger-bg)',
          borderColor: '#F0C8D0',
          color: 'var(--danger)',
          fontSize: 13,
          marginBottom: 14,
          padding: 14,
          lineHeight: 1.5,
        }}
      >
        <strong>เหรียญในวอลเล็ตคืนไม่ได้</strong>
        {' — '}หน้านี้อ้างอิงประวัติชำระ/เติมเท่านั้น · คืนเงินผ่าน gateway ยังไม่เปิด
        {' · '}
        <Link to="/legal/coins" style={{ color: 'inherit', fontWeight: 700 }}>นโยบายเหรียญ</Link>
      </div>

      <div className="card admin-table-card">
        <table className="admin-table">
          <thead>
            <tr>
              <th>ผู้ใช้</th>
              <th>แพ็ก / รายการ</th>
              <th>สถานะ</th>
              <th>Provider</th>
              <th>เวลา</th>
              <th style={{ textAlign: 'right' }}>Gold</th>
              <th style={{ textAlign: 'right' }}>฿</th>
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
                  <div style={{ fontWeight: 600 }}>{r.pack_name || '—'}</div>
                  <div className="muted" style={{ fontSize: 11 }}>
                    {r.transaction_id ? `${r.transaction_id.slice(0, 8)}…` : '—'}
                  </div>
                </td>
                <td>
                  <Badge kind={r.status === 'succeeded' || r.status === 'paid' ? 'ok' : 'note'}>
                    {r.status || '—'}
                  </Badge>
                </td>
                <td className="muted" style={{ fontSize: 12 }}>
                  {r.provider}
                  {r.provider_ref ? ` · ${r.provider_ref.slice(0, 10)}` : ''}
                </td>
                <td className="muted" style={{ fontSize: 12 }}>
                  {r.created_at ? new Date(r.created_at).toLocaleString('th-TH') : '—'}
                </td>
                <td style={{ textAlign: 'right', fontWeight: 700 }}>{r.coins.toLocaleString('th-TH')}</td>
                <td style={{ textAlign: 'right' }}>{r.amount_thb.toLocaleString('th-TH')}</td>
              </tr>
            ))}
            {!rows.length && (
              <tr>
                <td colSpan={7} className="muted" style={{ padding: 20 }}>
                  ยังไม่มีประวัติชำระในระบบ — เมื่อมี PG จริง รายการจะโผล่ที่นี่เพื่อใช้ตรวจสอบคืนเงิน
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
