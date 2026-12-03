import { useEffect, useState } from 'react';
import { IconLine } from './icons';
import { api } from '../lib/supabase';
import { notifyError } from '../lib/errors';
import type { LinePublicConfig } from '../lib/api';

let cached: Promise<LinePublicConfig | null> | null = null;

/** ค่า LINE สาธารณะ (ปุ่มล็อกอิน / ลิงก์เพิ่มเพื่อน) — โหมด mock หรือยังไม่มีฟังก์ชันนี้ = null */
export function loadLinePublicConfig(force = false): Promise<LinePublicConfig | null> {
  if (!api.linePublicConfig) return Promise.resolve(null);
  if (!cached || force) {
    cached = api.linePublicConfig().catch(() => null);
  }
  return cached;
}

export function useLinePublicConfig(): LinePublicConfig | null | undefined {
  const [cfg, setCfg] = useState<LinePublicConfig | null | undefined>(undefined);
  useEffect(() => {
    let cancelled = false;
    void loadLinePublicConfig().then((c) => {
      if (!cancelled) setCfg(c);
    });
    return () => { cancelled = true; };
  }, []);
  return cfg;
}

interface Props {
  /** เส้นทางที่จะไปต่อหลังล็อกอิน/ผูกบัญชีสำเร็จ */
  next?: string;
  mode?: 'login' | 'link';
  label?: string;
  /** ขีด "หรือ" คั่นด้านบน (ใช้ใต้ฟอร์มอีเมล) */
  withDivider?: boolean;
  disabled?: boolean;
}

/** ปุ่มเข้าสู่ระบบ/เชื่อมต่อด้วย LINE — ซ่อนเองเมื่อแอดมินยังไม่เปิดใช้ */
export function LineLoginButton({ next = '/', mode = 'login', label, withDivider = false, disabled }: Props) {
  const cfg = useLinePublicConfig();
  const [busy, setBusy] = useState(false);

  if (!cfg?.login_enabled || !api.lineLoginStart) return null;

  async function go() {
    if (!api.lineLoginStart) return;
    setBusy(true);
    try {
      const url = await api.lineLoginStart({ mode, next });
      window.location.assign(url);
    } catch (e) {
      notifyError(e);
      setBusy(false);
    }
  }

  const text = label ?? (mode === 'link' ? 'เชื่อมต่อ LINE' : 'เข้าสู่ระบบด้วย LINE');

  return (
    <>
      {withDivider && (
        <div className="auth-divider" role="separator" aria-label="หรือ">
          <span>หรือ</span>
        </div>
      )}
      <button
        type="button"
        className="btn btn-block btn-line"
        disabled={busy || disabled}
        onClick={() => { void go(); }}
      >
        <IconLine size={22} />
        <span>{busy ? 'กำลังไปที่ LINE…' : text}</span>
      </button>
    </>
  );
}
