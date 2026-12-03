import { useState } from 'react';
import { IconGoogle } from './icons';
import { api } from '../lib/supabase';
import { notifyError } from '../lib/errors';
import { isGoogleLoginEnabled } from '../lib/googleFlag';

/** ปุ่มล็อกอินด้วย Google — ซ่อนตัวเองเมื่อยังไม่เปิดใช้ (ดู isGoogleLoginEnabled) */

interface Props {
  /** เส้นทางที่จะไปต่อหลังล็อกอินสำเร็จ */
  next?: string;
  label?: string;
  /** ขีด "หรือ" คั่นด้านบน */
  withDivider?: boolean;
  disabled?: boolean;
}

export function GoogleLoginButton({ next = '/', label, withDivider = false, disabled }: Props) {
  const [busy, setBusy] = useState(false);

  if (!isGoogleLoginEnabled() || !api.googleLoginStart) return null;

  async function go() {
    if (!api.googleLoginStart) return;
    setBusy(true);
    try {
      // สำเร็จ = เบราว์เซอร์ถูก redirect ไป Google แล้ว ไม่ต้องรีเซ็ต busy
      await api.googleLoginStart(next);
    } catch (e) {
      notifyError(e);
      setBusy(false);
    }
  }

  return (
    <>
      {withDivider && (
        <div className="auth-divider" role="separator" aria-label="หรือ">
          <span>หรือ</span>
        </div>
      )}
      <button
        type="button"
        className="btn btn-block btn-google"
        disabled={busy || disabled}
        onClick={() => { void go(); }}
      >
        <IconGoogle size={20} />
        <span>{busy ? 'กำลังไปที่ Google…' : (label ?? 'เข้าสู่ระบบด้วย Google')}</span>
      </button>
    </>
  );
}
