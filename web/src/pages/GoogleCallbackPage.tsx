import { useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { PageLoading } from '../components/PageLoading';
import { toast } from '../components/Toast';
import { useApp } from '../context/AppContext';
import { notifyCode, notifyError } from '../lib/errors';
import { takeGoogleNext } from '../lib/googleLogin';
import { needsProfileCompletion, profileCompletionHref } from '../lib/profileCompletion';
import { api } from '../lib/supabase';
import type { SessionUser } from '../lib/types';

/** ล้าง token/error ออกจาก URL หลังอ่านเสร็จ */
function clearAuthParamsFromUrl() {
  window.history.replaceState(null, '', window.location.pathname);
}

/** หน้า redirect กลับจาก Google — Supabase ใส่ผลไว้ใน #fragment (implicit flow) */
export function GoogleCallbackPage() {
  const nav = useNavigate();
  const { applySession } = useApp();
  const started = useRef(false);
  const nextRef = useRef('/');

  function afterLogin(u: SessionUser) {
    // บัญชีจาก Google มีอีเมลจริงอยู่แล้ว แต่ยังต้องกรอกวันเกิดก่อนใช้งาน (ถ้ายังไม่มี)
    if (needsProfileCompletion(u)) {
      nav(profileCompletionHref(nextRef.current), { replace: true });
      return;
    }
    toast.ok('เข้าสู่ระบบแล้ว');
    nav(nextRef.current, { replace: true });
  }

  async function run() {
    nextRef.current = takeGoogleNext();
    const loginDest = `/auth/login?next=${encodeURIComponent(nextRef.current)}`;
    const hash = new URLSearchParams(window.location.hash.replace(/^#/, ''));
    const query = new URLSearchParams(window.location.search);
    const oauthError = hash.get('error') ?? query.get('error');

    if (oauthError) {
      clearAuthParamsFromUrl();
      if (oauthError === 'access_denied') toast.info('ยกเลิกการเข้าสู่ระบบด้วย Google');
      else notifyCode('AUTH-034');
      nav(loginDest, { replace: true });
      return;
    }

    if (!api.googleLoginFinish) {
      clearAuthParamsFromUrl();
      notifyCode('SYS-015');
      nav(loginDest, { replace: true });
      return;
    }

    try {
      // ต้องเรียกก่อนลบ fragment — Supabase อ่าน token จาก URL ตอนสร้าง session
      const u = await api.googleLoginFinish();
      clearAuthParamsFromUrl();
      await applySession(u);
      afterLogin(u);
    } catch (err) {
      // AUTH-014 (เครื่องที่ 6) แสดงเป็นข้อความ และกลับไปหน้าเข้าสู่ระบบ (ไม่มีหน้าเลือกเครื่องแล้ว)
      clearAuthParamsFromUrl();
      notifyError(err);
      nav(loginDest, { replace: true });
    }
  }

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void run();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return <PageLoading label="กำลังเข้าสู่ระบบด้วย Google…" />;
}
