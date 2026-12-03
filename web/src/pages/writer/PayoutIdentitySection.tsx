import { useEffect, useState } from 'react';
import { BirthDateField, type BirthDateValue } from '../../components/BirthDateField';
import { FileDropZone } from '../../components/FileDropZone';
import { TextArea, TextInput } from '../../components/TextInput';
import { toast } from '../../components/Toast';
import { PAYOUT_DOC_MAX_FILES, type PayoutDocKind, type WriterPayoutIdentity } from '../../lib/api';
import { notifyCode, notifyError } from '../../lib/errors';
import { prepareSlipImage } from '../../lib/slipImage';
import { api } from '../../lib/supabase';

const DOC_ACCEPT = ['image/jpeg', 'image/png', 'image/webp'] as const;

/** เอกสาร 2 รายการที่ต้องแนบ (ไม่มีเลขบัตรประชาชน · ข้อความรับรองเซ็นกำกับบนสำเนาแต่ละใบ) */
const DOCS: Array<{ kind: PayoutDocKind; label: string; count: 'id_card_count' | 'bank_book_count' }> = [
  { kind: 'id_card', label: 'สำเนาบัตรประชาชน', count: 'id_card_count' },
  { kind: 'bank_book', label: 'สำเนาสมุดบัญชีธนาคาร', count: 'bank_book_count' },
];

type DocFiles = Record<PayoutDocKind, File[]>;
const NO_FILES: DocFiles = { id_card: [], bank_book: [] };

/** ส่วนยืนยันตัวตนสำหรับถอนเงิน — อยู่ในหน้าตั้งค่าการถอน แยกการบันทึกจากช่องทางรับเงิน */
export function PayoutIdentitySection() {
  const [identity, setIdentity] = useState<WriterPayoutIdentity | null>(null);
  const [name, setName] = useState('');
  const [birth, setBirth] = useState<BirthDateValue>({ iso: '', ok: false, error: null, isAdult: false });
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [files, setFiles] = useState<DocFiles>(NO_FILES);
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

  function setKindFiles(kind: PayoutDocKind, next: File[]) {
    setFiles((prev) => ({ ...prev, [kind]: next }));
  }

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
    const missing = DOCS.filter((d) => files[d.kind].length === 0 && !(identity?.[d.count] ?? 0));
    if (missing.length) { notifyCode('VAL-173'); return; }

    setBusy(true);
    try {
      // รายการที่เลือกไฟล์ใหม่ → อัปโหลดทีละไฟล์แล้วแทนที่ทั้งชุด · รายการที่ไม่เลือก → ใช้ไฟล์เดิม
      const paths: Record<PayoutDocKind, string[] | null> = { id_card: null, bank_book: null };
      for (const d of DOCS) {
        const list = files[d.kind];
        if (list.length === 0) continue;
        const uploaded: string[] = [];
        for (const f of list) {
          const blob = await prepareSlipImage(f);
          uploaded.push(await api.uploadPayoutDocument(d.kind, blob));
        }
        paths[d.kind] = uploaded;
      }
      const next = await api.saveWriterPayoutIdentity({
        legal_name: nm,
        birth_date: birth.iso,
        phone: digits,
        address: ad,
        id_card_paths: paths.id_card,
        bank_book_paths: paths.bank_book,
      });
      setIdentity(next);
      setFiles(NO_FILES);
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
          โปรดแนบกำกับบนสำเนาทุกใบ “ใช้สำหรับการยืนยันตัวกับ Stock Comic เท่านั้น” แล้วอัปโหลดในช่องด้านล่าง
        </p>
      </div>

      <div className="wp-form-grid" style={{ marginTop: 12 }}>
        {DOCS.map((d) => {
          const uploaded = identity?.[d.count] ?? 0;
          return (
            <div className="field wp-field-full" key={d.kind}>
              <FileDropZone
                files={files[d.kind]}
                onChange={(next) => setKindFiles(d.kind, next)}
                onReject={(reason) => {
                  if (reason === 'type') notifyCode('UPL-002');
                  else notifyCode('VAL-207', { max: PAYOUT_DOC_MAX_FILES });
                }}
                accept={DOC_ACCEPT}
                maxFiles={PAYOUT_DOC_MAX_FILES}
                label={d.label}
                disabled={busy}
              />
              {uploaded > 0 && (
                <p className="hint" style={{ margin: '6px 0 0' }}>
                  {files[d.kind].length > 0
                    ? `จะแทนที่ไฟล์เดิมที่อัปโหลดไว้ ${uploaded} ไฟล์`
                    : `อัปโหลดแล้ว ${uploaded} ไฟล์ · เลือกไฟล์ใหม่เพื่อแทนที่ทั้งชุด`}
                </p>
              )}
            </div>
          );
        })}
      </div>

      <div className="wp-modal-actions" style={{ marginTop: 12 }}>
        <button type="button" className="btn btn-primary" disabled={busy} onClick={() => { void save(); }}>
          {busy ? 'กำลังบันทึก…' : 'บันทึกยืนยันตัวตน'}
        </button>
      </div>
    </section>
  );
}
