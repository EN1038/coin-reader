import { BirthDateField, type BirthDateValue } from '../../components/BirthDateField';
import { FileDropZone } from '../../components/FileDropZone';
import { TextInput } from '../../components/TextInput';
import {
  EMPTY_THAI_ADDRESS,
  ThaiAddressFields,
  isThaiAddressComplete,
  type ThaiAddressValue,
} from '../../components/ThaiAddressFields';
import {
  PAYOUT_DOC_MAX_FILES,
  type PayoutDocKind,
  type PayoutIdentityStatus,
  type WriterPayoutIdentity,
} from '../../lib/api';
import { notifyCode, type ErrorCode } from '../../lib/errors';
import { prepareSlipImage } from '../../lib/slipImage';
import { api } from '../../lib/supabase';

const DOC_ACCEPT = ['image/jpeg', 'image/png', 'image/webp'] as const;

/** เอกสาร 2 รายการที่ต้องแนบ (ไม่มีเลขบัตรประชาชน · ข้อความรับรองเซ็นกำกับบนสำเนาแต่ละใบ) */
const DOCS: Array<{ kind: PayoutDocKind; label: string; count: 'id_card_count' | 'bank_book_count' }> = [
  { kind: 'id_card', label: 'สำเนาบัตรประชาชน', count: 'id_card_count' },
  { kind: 'bank_book', label: 'สำเนาสมุดบัญชีธนาคาร', count: 'bank_book_count' },
];

export type PayoutDocFiles = Record<PayoutDocKind, File[]>;

/** ค่าในฟอร์มยืนยันตัวตน (เก็บที่หน้าหลัก เพื่อบันทึกพร้อมข้อมูลรับเงินในครั้งเดียว) */
export interface PayoutIdentityForm {
  name: string;
  birth: BirthDateValue;
  phone: string;
  address: ThaiAddressValue;
  files: PayoutDocFiles;
}

const NO_BIRTH: BirthDateValue = { iso: '', ok: false, error: null, isAdult: false };

export function emptyIdentityForm(): PayoutIdentityForm {
  return {
    name: '',
    birth: NO_BIRTH,
    phone: '',
    address: EMPTY_THAI_ADDRESS,
    files: { id_card: [], bank_book: [] },
  };
}

/** เติมฟอร์มจากข้อมูลที่เคยบันทึกไว้ (ข้อมูลเก่าที่มีแต่ที่อยู่ข้อความเดียวจะใส่ในช่องที่อยู่ให้) */
export function identityFormFromSaved(i: WriterPayoutIdentity | null): PayoutIdentityForm {
  const base = emptyIdentityForm();
  if (!i) return base;
  const hasParts = Boolean(i.province && i.district && i.subdistrict);
  return {
    ...base,
    name: i.legal_name,
    birth: { iso: i.birth_date ?? '', ok: Boolean(i.birth_date), error: null, isAdult: true },
    phone: i.phone,
    address: {
      line: hasParts ? i.address_line : i.address,
      province: i.province,
      district: i.district,
      subdistrict: i.subdistrict,
      postcode: i.postcode,
    },
  };
}

/** คืนรหัสข้อผิดพลาดจาก catalog หรือ null ถ้าผ่าน */
export function validateIdentityForm(form: PayoutIdentityForm, saved: WriterPayoutIdentity | null): ErrorCode | null {
  const nm = form.name.trim();
  if (nm.length < 2 || nm.length > 120) return 'PAY-207';
  if (!form.birth.ok || !form.birth.iso) return form.birth.error ?? 'VAL-206';
  if (!/^0\d{8,9}$/.test(form.phone.replace(/\D/g, ''))) return 'VAL-205';
  if (!isThaiAddressComplete(form.address)) return 'VAL-208';
  const missing = DOCS.filter((d) => form.files[d.kind].length === 0 && !(saved?.[d.count] ?? 0));
  if (missing.length) return 'VAL-173';
  return null;
}

/** อัปโหลดเฉพาะรายการที่เลือกไฟล์ใหม่ → คืน path (null = ใช้ไฟล์เดิม) */
export async function uploadIdentityDocs(files: PayoutDocFiles): Promise<Record<PayoutDocKind, string[] | null>> {
  const paths: Record<PayoutDocKind, string[] | null> = { id_card: null, bank_book: null };
  if (!api.uploadPayoutDocument) throw new Error('uploadPayoutDocument unavailable');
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
  return paths;
}

function statusNotice(status: PayoutIdentityStatus, note: string | null): string {
  if (status === 'approved') return 'แอดมินอนุมัติการยืนยันตัวตนแล้ว · ถอนเงินได้ตามปกติ';
  if (status === 'pending') return 'ส่งข้อมูลแล้ว · รอแอดมินตรวจสอบ จะแจ้งถอนได้หลังอนุมัติ';
  if (status === 'rejected') {
    return `ไม่ผ่านการตรวจสอบ${note ? `: ${note}` : ''} · แก้ไขข้อมูลแล้วบันทึกใหม่`;
  }
  return 'ต้องกรอกให้ครบ แอดมินจะตรวจสอบและอนุมัติก่อน จึงจะแจ้งถอนได้';
}

type Props = {
  value: PayoutIdentityForm;
  onChange: (updater: (prev: PayoutIdentityForm) => PayoutIdentityForm) => void;
  /** ข้อมูลที่บันทึกไว้แล้วบนเซิร์ฟเวอร์ (สถานะ + จำนวนไฟล์เดิม) */
  saved: WriterPayoutIdentity | null;
  busy?: boolean;
};

/** ส่วนยืนยันตัวตนสำหรับถอนเงิน — เป็นส่วนหนึ่งของฟอร์ม "ตั้งค่าข้อมูลการถอน" บันทึกครั้งเดียว */
export function PayoutIdentityFields({ value, onChange, saved, busy = false }: Props) {
  function set<K extends keyof PayoutIdentityForm>(key: K, next: PayoutIdentityForm[K]) {
    onChange((prev) => ({ ...prev, [key]: next }));
  }

  return (
    <section className="wp-identity" aria-label="ยืนยันตัวตนสำหรับถอนเงิน" style={{ marginTop: 20 }}>
      <h3 style={{ marginBottom: 4 }}>ยืนยันตัวตนสำหรับถอนเงิน</h3>
      <p className="hint" style={{ marginTop: 0 }}>
        {statusNotice(saved?.status ?? 'none', saved?.review_note ?? null)}
      </p>

      <div className="wp-form-grid">
        <div className="field wp-field-full">
          <label htmlFor="pid-name">ชื่อ-นามสกุล (ตามบัตรประชาชน)</label>
          <TextInput
            id="pid-name"
            value={value.name}
            maxLength={120}
            disabled={busy}
            onChange={(e) => set('name', e.target.value)}
          />
        </div>
        <div className="field">
          <label>วันเดือนปีเกิด</label>
          <BirthDateField
            initialIso={saved?.birth_date}
            onChange={(birth) => onChange((prev) => ({ ...prev, birth }))}
          />
        </div>
        <div className="field">
          <label htmlFor="pid-phone">หมายเลขโทรศัพท์</label>
          <TextInput
            id="pid-phone"
            inputMode="tel"
            value={value.phone}
            maxLength={12}
            disabled={busy}
            placeholder="0812345678"
            onChange={(e) => set('phone', e.target.value)}
          />
        </div>
        <div className="field wp-field-full">
          <ThaiAddressFields
            idPrefix="pid-addr"
            value={value.address}
            disabled={busy}
            onChange={(address) => set('address', address)}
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
          const uploaded = saved?.[d.count] ?? 0;
          return (
            <div className="field wp-field-full" key={d.kind}>
              <FileDropZone
                files={value.files[d.kind]}
                onChange={(next) => onChange((prev) => ({ ...prev, files: { ...prev.files, [d.kind]: next } }))}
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
                  {value.files[d.kind].length > 0
                    ? `จะแทนที่ไฟล์เดิมที่อัปโหลดไว้ ${uploaded} ไฟล์`
                    : `อัปโหลดแล้ว ${uploaded} ไฟล์ · เลือกไฟล์ใหม่เพื่อแทนที่ทั้งชุด`}
                </p>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}
