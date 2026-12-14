import { useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { PageLoading } from '../components/PageLoading';
import { toast } from '../components/Toast';
import { useApp } from '../context/AppContext';
import { notifyCode, notifyError, type ErrorCode } from '../lib/errors';
import { parseLineCallbackHash, takeLineClientNonce, type LineCallbackParams } from '../lib/lineClient';
import { needsProfileCompletion, profileCompletionHref } from '../lib/profileCompletion';
import { api } from '../lib/supabase';
import type { SessionUser } from '../lib/types';

const ERROR_CODE: Record<string, ErrorCode> = {
  disabled: 'AUTH-023',
  already_linked: 'AUTH-025',
  has_line: 'AUTH-026',
};

/** หน้า redirect กลับจาก LINE — โทเค็นอยู่ใน #fragment (ไม่ถูกส่งไปเซิร์ฟเวอร์/Referer) */
export function LineCallbackPage() {
  const nav = useNavigate();
  const { applySession, refresh } = useApp();
  const started = useRef(false);
  const nextRef = useRef('/');
  const isNewRef = useRef(false);

  function afterLogin(u: SessionUser) {
    // บัญชีใหม่จาก LINE / บัญชียังไม่มีวันเกิดต้องกรอกก่อนใช้งาน (กันกดย้อนกลับข้ามขั้น)
    if (isNewRef.current || needsProfileCompletion(u)) {
      nav(profileCompletionHref(nextRef.current), { replace: true });
      return;
    }
    toast.ok('เข้าสู่ระบบแล้ว');
    nav(nextRef.current, { replace: true });
  }

  async function run(p: LineCallbackParams) {
    nextRef.current = p.x;
    isNewRef.current = p.isNew;
    const loginDest = `/auth/login?next=${encodeURIComponent(p.x)}`;
    const failDest = p.x.startsWith('/me/') ? p.x : loginDest;

    // ค่าผูกกับแท็บต้องตรงกับที่เก็บไว้ตอนกดปุ่ม — กัน login CSRF
    const expected = takeLineClientNonce();
    if (!p.c || !expected || p.c !== expected) {
      // ดูสาเหตุใน DevTools → Console (ไม่มี token/nonce ในข้อความ)
      console.warn('[line-login] client nonce check failed', {
        hasCallbackNonce: Boolean(p.c),
        hasStoredNonce: Boolean(expected),
        serverError: p.error || null,
      });
      notifyCode('AUTH-024');
      nav(loginDest, { replace: true });
      return;
    }

    if (p.error) {
      if (p.error === 'cancelled') toast.info('ยกเลิกการเข้าสู่ระบบด้วย LINE');
      else notifyCode(ERROR_CODE[p.error] ?? 'AUTH-024');
      nav(failDest, { replace: true });
      return;
    }

    if (p.linked) {
      try {
        await refresh();
      } catch {
        /* หน้าปลายทางโหลดสถานะเองได้ */
      }
      toast.ok('เชื่อมต่อ LINE แล้ว');
      nav(p.x, { replace: true });
      return;
    }

    if (!p.th || !api.lineLoginFinish) {
      notifyCode('AUTH-024');
      nav(loginDest, { replace: true });
      return;
    }

    try {
      const u = await api.lineLoginFinish(p.th);
      await applySession(u);
      afterLogin(u);
    } catch (err) {
      // AUTH-014 (เครื่องที่ 6) แสดงเป็นข้อความ และกลับไปหน้าเข้าสู่ระบบ (ไม่มีหน้าเลือกเครื่องแล้ว)
      notifyError(err);
      nav(loginDest, { replace: true });
    }
  }

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const p = parseLineCallbackHash(window.location.hash);
    // ลบโทเค็นออกจาก URL ทันที
    window.history.replaceState(null, '', window.location.pathname);
    void run(p);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return <PageLoading label="กำลังเข้าสู่ระบบด้วย LINE…" />;
}
