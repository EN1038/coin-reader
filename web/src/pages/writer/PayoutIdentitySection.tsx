import { useEffect, useState } from 'react';
import { BirthDateField, type BirthDateValue } from '../../components/BirthDateField';
import { TextArea, TextInput } from '../../components/TextInput';
import { toast } from '../../components/Toast';
import { IconUpload } from '../../components/icons';
import type { PayoutDocKind, WriterPayoutIdentity } from '../../lib/api';
import { notifyCode, notifyError } from '../../lib/errors';
import { prepareSlipImage } from '../../lib/slipImage';
import { api } from '../../lib/supabase';

/** เอกสาร 3 รายการที่ต้องแนบ (ไม่มีเลขบัตรประชาชน) */
const DOCS: Array<{ kind: PayoutDocKind; label: string; done: 'has_id_card' | 'has_bank_book' | 'has_signed_copy' }> = [
  { kind: 'id_card', label: 'สำเนาบัตรประชาชน', done: 'has_id_card' },
  { kind: 'bank_book', label: 'สำเนาสมุดบัญชีธนาคาร', done: 'has_bank_book' },
  { kind: 'signed_copy', label: 'รูปสำเนาที่เซ็นรับรองแล้ว', done: 'has_signed_copy' },
];

/** ส่วนยืนยันตัวตนสำหรับถอนเงิน — อยู่ในหน้าตั้งค่าการถอน แยกการบันทึกจากช่องทางรับเงิน */
export function PayoutIdentitySection() {
  const [identity, setIdentity] = useState<WriterPayoutIdentity | null>(null);
  const [name, setName] = useState('');
  const [birth, setBirth] = useState<BirthDateValue>({ iso: '', ok: false, error: null, isAdult: false });
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [files, setFiles] = useState<Partial<Record<PayoutDocKind, File>>>({});
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!api.myPayoutIdentity) return;
    let cancelled = false;
    api.myPayoutIdentity()
      .then((i) => {
        if (cancelled) return;
        setIdentity(i);
        setName(i.legal_name);
        setPhone(i.phone);
        setAddress(i.address);
      })
      .catch((e) => { if (!cancelled) notifyError(e); });
    return () => { cancelled = true; };
  }, []);

  async function save() {
    if (!api.saveWriterPayoutIdentity || !api.uploadPayoutDocument) {
      notifyCode('SYS-015');
      return;
    }
    const nm = name.trim();
    const ad = address.trim();
    const digits = phone.replace(/\D/g, '');
    if (nm.length < 2 || nm.length > 120) { notifyCode('PAY-207'); return; }
    if (!birth.ok || !birth.iso) { notifyCode(birth.error ?? 'VAL-206'); return; }
    if (!/^0\d{8,9}$/.test(digits)) { notifyCode('VAL-205'); return; }
    if (ad.length < 10 || ad.length > 500) { notifyCode('PAY-207'); return; }
    const missing = DOCS.filter((d) => !files[d.kind] && !identity?.[d.done]);
    if (missing.length) { notifyCode('VAL-173'); return; }

    setBusy(true);
    try {
      const paths: Partial<Record<PayoutDocKind, string>> = {};
      for (const d of DOCS) {
        const f = files[d.kind];
        if (!f) continue;
        const blob = await prepareSlipImage(f);
        paths[d.kind] = await api.uploadPayoutDocument(d.kind, blob);
      }
      const next = await api.saveWriterPayoutIdentity({
        legal_name: nm,
        birth_date: birth.iso,
        phone: digits,
        address: ad,
        id_card_path: paths.id_card ?? null,
        bank_book_path: paths.bank_book ?? null,
        signed_copy_path: paths.signed_copy ?? null,
      });
      setIdentity(next);
      setFiles({});
      toast.ok(next.complete ? 'บันทึกยืนยันตัวตนแล้ว ถอนเงินได้ตามปกติ' : 'บันทึกแล้ว กรุณาแนบเอกสารให้ครบ');
    } catch (e) {
      notifyError(e, { scope: 'payoutIdentity' });
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="wp-identity" aria-label="ยืนยันตัวตนสำหรับถอนเงิน" style={{ marginTop: 20 }}>
      <h3 style={{ marginBottom: 4 }}>ยืนยันตัวตนสำหรับถอนเงิน</h3>
      <p className="hint" style={{ marginTop: 0 }}>
        {identity?.complete
          ? 'ยืนยันตัวตนครบแล้ว · แก้ไขได้ทุกเมื่อ'
          : 'ยังไม่ครบ — ต้องบันทึกให้ครบก่อนจึงจะขอถอนเงินได้'}
      </p>

      <div className="wp-form-grid">
        <div className="field wp-field-full">
          <label htmlFor="pid-name">ชื่อ-นามสกุล (ตามบัตรประชาชน)</label>
          <TextInput id="pid-name" value={name} maxLength={120} onChange={(e) => setName(e.target.value)} />
        </div>
        <div className="field">
          <label>วันเดือนปีเกิด</label>
          <BirthDateField onChange={setBirth} />
        </div>
        <div className="field">
          <label htmlFor="pid-phone">หมายเลขโทรศัพท์</label>
          <TextInput
            id="pid-phone"
            inputMode="tel"
            value={phone}
            maxLength={12}
            placeholder="0812345678"
            onChange={(e) => setPhone(e.target.value)}
          />
        </div>
        <div className="field wp-field-full">
          <label htmlFor="pid-addr">ที่อยู่ (ตามบัตรประชาชน)</label>
          <TextArea
            id="pid-addr"
            rows={3}
            maxLength={500}
            value={address}
            onChange={(e) => setAddress(e.target.value)}
          />
        </div>
      </div>

      <div className="wp-alert" style={{ marginTop: 12 }}>
        <strong>การเซ็นรับรองสำเนา</strong>
        <p style={{ margin: '6px 0 0' }}>
          เซ็นชื่อกำกับบนสำเนาทุกใบ พร้อมข้อความ
          {' '}“สำเนาถูกต้อง ใช้สำหรับการยืนยันตัวกับ Stock Comic เท่านั้น”
          {' '}แล้วถ่ายรูปอัปโหลดในช่องด้านล่าง
        </p>
      </div>

      <div className="wp-form-grid" style={{ marginTop: 12 }}>
        {DOCS.map((d) => (
          <div className="field wp-field-full" key={d.kind}>
            <label className="slip-drop">
              <span className="slip-drop-label">
                <IconUpload size={18} />
                <span>
                  {files[d.kind]?.name
                    ?? (identity?.[d.done] ? `${d.label} · อัปโหลดแล้ว (เลือกใหม่เพื่อเปลี่ยน)` : d.label)}
                </span>
              </span>
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) setFiles((prev) => ({ ...prev, [d.kind]: f }));
                }}
              />
            </label>
          </div>
        ))}
      </div>

      <div className="wp-modal-actions" style={{ marginTop: 12 }}>
        <button type="button" className="btn btn-primary" disabled={busy} onClick={() => { void save(); }}>
          {busy ? 'กำลังบันทึก…' : 'บันทึกยืนยันตัวตน'}
        </button>
      </div>
    </section>
  );
}
