import { useState } from 'react';
import { useApp } from '../context/AppContext';
import { Portal } from './Portal';
import { Select } from './Select';
import { TextInput } from './TextInput';
import { toast } from './Toast';
import { notifyCode } from '../lib/errors';

type LimitMode = 'limited' | 'unlimited';

/**
 * Consent dialog for auto-unlock. Opened from AutoUnlockToggle (button, not a switch).
 * onConfirm(limit): limit = total Gold cap, or null for ไม่จำกัด.
 */
export function AutoUnlockSheet({
  price,
  busy,
  onConfirm,
  onClose,
}: {
  /** Price of the chapter being shown as example (null if unknown) */
  price: number | null;
  busy?: boolean;
  onConfirm: (limit: number | null) => void;
  onClose: () => void;
}) {
  const { balance } = useApp();
  const [mode, setMode] = useState<LimitMode>('limited');
  const [limitText, setLimitText] = useState('');

  function submit() {
    if (busy) return;
    if (mode === 'unlimited') {
      onConfirm(null);
      return;
    }
    const n = Number(limitText);
    if (!Number.isInteger(n) || n <= 0) {
      notifyCode('VAL-100');
      return;
    }
    if (price != null && n < price) {
      toast.error(`วงเงินต้องไม่น้อยกว่าราคาตอน (${price} Gold)`);
      return;
    }
    onConfirm(n);
  }

  return (
    <Portal>
      <div className="sheet-bg sheet-bg--center" onClick={onClose} role="presentation">
        <div
          className="sheet sheet--dialog"
          onClick={(e) => e.stopPropagation()}
          role="dialog"
          aria-modal="true"
          aria-labelledby="auto-unlock-title"
        >
          <div className="handle" />
          <h2 id="auto-unlock-title" style={{ fontSize: 18, marginBottom: 8 }}>เปิดปลดล็อกอัตโนมัติ</h2>
          <p style={{ fontSize: 14, lineHeight: 1.55, marginBottom: 6 }}>
            ตอนถัดไปจะถูกหักเหรียญจากยอดคงเหลืออัตโนมัติ โดยไม่ต้องกดยืนยันอีก
          </p>
          <p style={{ fontSize: 13, color: 'var(--text-muted)', marginBottom: 16 }}>ปิดได้ทุกเมื่อจากปุ่มนี้</p>

          <div className="card" style={{ marginBottom: 12 }}>
            <div className="row-between" style={{ marginBottom: 10 }}>
              <span>ยอด Gold คงเหลือ</span>
              <span>{balance} Gold</span>
            </div>
            <div className="row-between">
              <span>ราคาตอน (ตัวอย่าง)</span>
              <span>{price != null ? `${price} Gold` : '—'}</span>
            </div>
          </div>

          <div style={{ marginBottom: 12 }}>
            <Select<LimitMode>
              value={mode}
              onChange={setMode}
              aria-label="วงเงินปลดล็อกอัตโนมัติ"
              options={[
                { value: 'limited', label: 'ตั้งวงเงินรวม' },
                { value: 'unlimited', label: 'ไม่จำกัด (หักต่อเนื่องจนหมดยอด)' },
              ]}
            />
          </div>

          {mode === 'limited' && (
            <div style={{ marginBottom: 12 }}>
              <TextInput
                type="number"
                inputMode="numeric"
                min={1}
                step={1}
                value={limitText}
                onChange={(e) => setLimitText(e.target.value)}
                placeholder="วงเงินรวม (Gold)"
                aria-label="วงเงินรวม (Gold)"
              />
              <p style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 6, lineHeight: 1.5 }}>
                นับรวมตั้งแต่เปิดจนกว่าจะปิด เมื่อถึงวงเงินระบบจะหยุดหักให้อัตโนมัติ
              </p>
            </div>
          )}

          <p style={{ fontSize: 11, color: 'var(--text-muted)', marginBottom: 14, lineHeight: 1.5 }}>
            Gold ที่ใช้ไปคืนเงินสดไม่ได้ · ถ้าราคาตอนเปลี่ยนหลังเปิด ระบบจะไม่หักราคาใหม่อัตโนมัติ
          </p>

          <button type="button" className="btn btn-ghost btn-block" autoFocus onClick={onClose} disabled={busy}>
            ยกเลิก
          </button>
          <button type="button" className="btn btn-coin btn-block" style={{ marginTop: 8 }} disabled={busy} onClick={submit}>
            {busy ? 'กำลังเปิด…' : 'เปิดใช้งาน'}
          </button>
        </div>
      </div>
    </Portal>
  );
}
