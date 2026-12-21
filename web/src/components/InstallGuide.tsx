import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { IconX } from './icons';

export function InstallGuide({
  open,
  ios,
  onClose,
}: {
  open: boolean;
  ios: boolean;
  onClose: () => void;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = prev;
    };
  }, [open, onClose]);

  if (!open) return null;

  return createPortal(
    <div className="install-sheet-bg" onClick={onClose} role="presentation">
      <div
        className="install-sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby="install-sheet-title"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="install-sheet-head">
          <h2 id="install-sheet-title">ติดตั้ง Stock Comic</h2>
          <button type="button" className="install-sheet-close" onClick={onClose} aria-label="ปิด">
            <IconX size={18} />
          </button>
        </div>
        {ios ? (
          <ol className="install-sheet-steps">
            <li>เปิดเว็บนี้ใน Safari</li>
            <li>กดปุ่มแชร์ด้านล่างของหน้าจอ</li>
            <li>เลือก เพิ่มไปยังหน้าจอโฮม แล้วกด เพิ่ม</li>
          </ol>
        ) : (
          <ol className="install-sheet-steps">
            <li>เปิดเมนูของเบราว์เซอร์</li>
            <li>เลือกติดตั้งแอป หรือเพิ่มไปยังหน้าจอหลัก</li>
            <li>ยืนยันการติดตั้ง แล้วเปิดจากไอคอนบนหน้าจอ</li>
          </ol>
        )}
        <button type="button" className="btn btn-primary btn-block" onClick={onClose}>
          เข้าใจแล้ว
        </button>
      </div>
    </div>,
    document.body,
  );
}
