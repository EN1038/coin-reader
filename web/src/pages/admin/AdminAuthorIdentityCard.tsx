import { useEffect, useState } from 'react';
import { Badge } from '../../components/Badge';
import type { AdminAuthorIdentity } from '../../lib/api';
import { notifyError } from '../../lib/errors';
import { api } from '../../lib/supabase';

const DOC_ROWS: Array<{ key: 'id_card_path' | 'bank_book_path' | 'signed_copy_path'; label: string }> = [
  { key: 'id_card_path', label: 'สำเนาบัตรประชาชน' },
  { key: 'bank_book_path', label: 'สำเนาสมุดบัญชีธนาคาร' },
  { key: 'signed_copy_path', label: 'รูปเซ็นรับรองสำเนา' },
];

/** การ์ดยืนยันตัวตนสำหรับการเงิน — ดูเอกสารผ่านลิงก์อายุสั้นเท่านั้น */
export function AdminAuthorIdentityCard({ authorId }: { authorId: string }) {
  const [data, setData] = useState<AdminAuthorIdentity | null>(null);
  const [loading, setLoading] = useState(true);
  const [openingKey, setOpeningKey] = useState<string | null>(null);

  useEffect(() => {
    if (!api.adminAuthorIdentity) return;
    let cancelled = false;
    api.adminAuthorIdentity(authorId)
      .then((d) => { if (!cancelled) setData(d); })
      .catch((e) => { if (!cancelled) notifyError(e); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [authorId]);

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

  return (
    <div className="card admin-table-card" style={{ marginTop: 14 }}>
      <div className="row-between" style={{ marginBottom: 12 }}>
        <h3 style={{ margin: 0, fontSize: 15 }}>ยืนยันตัวตนสำหรับถอนเงิน</h3>
        {data?.found && (
          data.complete
            ? <Badge kind="ok">ครบแล้ว</Badge>
            : <Badge kind="note">ยังไม่ครบ</Badge>
        )}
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
            <dt className="muted">บันทึกเมื่อ</dt>
            <dd style={{ margin: 0 }}>{data.submitted_at ? new Date(data.submitted_at).toLocaleString('th-TH') : '—'}</dd>
          </dl>

          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 12 }}>
            {DOC_ROWS.map((row) => {
              const path = data[row.key];
              return (
                <button
                  key={row.key}
                  type="button"
                  className="btn btn-ghost btn-sm"
                  disabled={!path || openingKey === row.key}
                  onClick={() => { if (path) void openDoc(path, row.key); }}
                >
                  {path ? `ดู${row.label}` : `${row.label} (ยังไม่แนบ)`}
                </button>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}
