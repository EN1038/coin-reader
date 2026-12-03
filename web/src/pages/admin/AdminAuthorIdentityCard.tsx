import { useCallback, useEffect, useState } from 'react';
import { Badge } from '../../components/Badge';
import { TextInput } from '../../components/TextInput';
import { toast } from '../../components/Toast';
import type { AdminAuthorIdentity } from '../../lib/api';
import { notifyCode, notifyError } from '../../lib/errors';
import { api } from '../../lib/supabase';

const DOC_ROWS: Array<{ key: 'id_card_paths' | 'bank_book_paths'; label: string }> = [
  { key: 'id_card_paths', label: 'สำเนาบัตรประชาชน' },
  { key: 'bank_book_paths', label: 'สำเนาสมุดบัญชีธนาคาร' },
];

function StatusBadge({ data }: { data: AdminAuthorIdentity }) {
  if (data.status === 'approved') return <Badge kind="ok">อนุมัติแล้ว</Badge>;
  if (data.status === 'rejected') return <Badge kind="danger">ไม่ผ่าน</Badge>;
  if (data.status === 'pending') return <Badge kind="note">รอตรวจ</Badge>;
  return <Badge kind="note">ยังไม่ส่ง</Badge>;
}

/** การ์ดยืนยันตัวตนสำหรับการเงิน — ดูเอกสารผ่านลิงก์อายุสั้น แล้วอนุมัติ/ไม่อนุมัติ (Creator ถอนได้หลังอนุมัติ) */
export function AdminAuthorIdentityCard({ authorId }: { authorId: string }) {
  const [data, setData] = useState<AdminAuthorIdentity | null>(null);
  const [loading, setLoading] = useState(true);
  const [openingKey, setOpeningKey] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [reviewBusy, setReviewBusy] = useState(false);

  const load = useCallback(async () => {
    if (!api.adminAuthorIdentity) return;
    try {
      setData(await api.adminAuthorIdentity(authorId));
    } catch (e) {
      notifyError(e);
    } finally {
      setLoading(false);
    }
  }, [authorId]);

  useEffect(() => {
    void load();
  }, [load]);

  // ยังไม่มี API (เช่นโหมดที่ยังไม่รองรับ) ไม่ต้องแสดงการ์ด
  if (!api.adminAuthorIdentity) return null;

  async function openDoc(path: string, key: string) {
    if (!api.adminPayoutDocUrl) return;
    setOpeningKey(key);
    try {
      const url = await api.adminPayoutDocUrl(path);
      if (url) window.open(url, '_blank', 'noopener,noreferrer');
    } catch (e) {
      notifyError(e);
    } finally {
      setOpeningKey(null);
    }
  }

  async function review(decision: 'approved' | 'rejected') {
    if (!api.adminReviewPayoutIdentity) {
      notifyCode('SYS-015');
      return;
    }
    if (decision === 'rejected' && note.trim().length < 5) {
      notifyCode('PAY-206');
      return;
    }
    setReviewBusy(true);
    try {
      await api.adminReviewPayoutIdentity(authorId, decision, note);
      toast.ok(decision === 'approved' ? 'อนุมัติการยืนยันตัวตนแล้ว · Creator แจ้งถอนได้' : 'บันทึกว่าไม่ผ่านแล้ว');
      setNote('');
      await load();
    } catch (e) {
      notifyError(e);
    } finally {
      setReviewBusy(false);
    }
  }

  const canReview = Boolean(data?.found && data.complete);

  return (
    <div className="card admin-table-card" style={{ marginTop: 14 }}>
      <div className="row-between" style={{ marginBottom: 12 }}>
        <h3 style={{ margin: 0, fontSize: 15 }}>ยืนยันตัวตนสำหรับถอนเงิน</h3>
        {data?.found && <StatusBadge data={data} />}
      </div>

      {loading && <div className="muted" style={{ fontSize: 13 }}>กำลังโหลด…</div>}

      {!loading && !data?.found && (
        <div className="muted" style={{ fontSize: 13 }}>Creator นี้ยังไม่ได้บันทึกข้อมูลยืนยันตัวตน</div>
      )}

      {!loading && data?.found && (
        <>
          <dl style={{ display: 'grid', gridTemplateColumns: 'max-content 1fr', gap: '6px 16px', margin: 0, fontSize: 14 }}>
            <dt className="muted">ชื่อ-นามสกุล</dt>
            <dd style={{ margin: 0 }}>{data.legal_name || '—'}</dd>
            <dt className="muted">วันเดือนปีเกิด</dt>
            <dd style={{ margin: 0 }}>{data.birth_date || '—'}</dd>
            <dt className="muted">โทรศัพท์</dt>
            <dd style={{ margin: 0 }}>{data.phone || '—'}</dd>
            <dt className="muted">ที่อยู่</dt>
            <dd style={{ margin: 0, whiteSpace: 'pre-wrap' }}>{data.address || '—'}</dd>
            <dt className="muted">ช่องทางรับเงิน</dt>
            <dd style={{ margin: 0 }}>
              {data.payout_method === 'crypto' ? 'คริปโต (USDT)' : data.payout_method === 'bank' ? 'บัญชีธนาคาร (THB)' : '—'}
            </dd>
            <dt className="muted">ส่งข้อมูลเมื่อ</dt>
            <dd style={{ margin: 0 }}>{data.submitted_at ? new Date(data.submitted_at).toLocaleString('th-TH') : '—'}</dd>
            {data.reviewed_at && (
              <>
                <dt className="muted">ตรวจเมื่อ</dt>
                <dd style={{ margin: 0 }}>
                  {new Date(data.reviewed_at).toLocaleString('th-TH')}
                  {data.review_note ? ` · ${data.review_note}` : ''}
                </dd>
              </>
            )}
          </dl>

          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 12 }}>
            {DOC_ROWS.flatMap((row) => {
              const paths = data[row.key] ?? [];
              if (paths.length === 0) {
                return [(
                  <button key={row.key} type="button" className="btn btn-ghost btn-sm" disabled>
                    {`${row.label} (ยังไม่แนบ)`}
                  </button>
                )];
              }
              return paths.map((path, i) => {
                const key = `${row.key}:${path}`;
                return (
                  <button
                    key={key}
                    type="button"
                    className="btn btn-ghost btn-sm"
                    disabled={openingKey === key}
                    onClick={() => { void openDoc(path, key); }}
                  >
                    {paths.length > 1 ? `ดู${row.label} (${i + 1}/${paths.length})` : `ดู${row.label}`}
                  </button>
                );
              });
            })}
          </div>

          {canReview && (
            <div style={{ marginTop: 16, paddingTop: 12, borderTop: '1px solid var(--line)' }}>
              <div className="muted" style={{ fontSize: 12, marginBottom: 4 }}>
                หมายเหตุ (ต้องกรอกอย่างน้อย 5 ตัวอักษรเมื่อไม่อนุมัติ)
              </div>
              <div style={{ maxWidth: 560 }}>
                <TextInput
                  value={note}
                  maxLength={1000}
                  disabled={reviewBusy}
                  onChange={(e) => setNote(e.target.value)}
                  aria-label="หมายเหตุการตรวจยืนยันตัวตน"
                />
              </div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 10 }}>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  disabled={reviewBusy || data.status === 'approved'}
                  onClick={() => { void review('approved'); }}
                >
                  อนุมัติ
                </button>
                <button
                  type="button"
                  className="btn btn-danger btn-sm"
                  disabled={reviewBusy || data.status === 'rejected'}
                  onClick={() => { void review('rejected'); }}
                >
                  ไม่อนุมัติ
                </button>
              </div>
            </div>
          )}
          {!canReview && (
            <div className="muted" style={{ fontSize: 12, marginTop: 12 }}>
              ข้อมูลยังไม่ครบ — อนุมัติไม่ได้จนกว่า Creator จะกรอกและแนบเอกสารให้ครบ
            </div>
          )}
        </>
      )}
    </div>
  );
}
