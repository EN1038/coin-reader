import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { PageLoading } from '../components/PageLoading';
import { DeviceLimitSheet } from '../components/DeviceLimitSheet';
import { toast } from '../components/Toast';
import { useApp } from '../context/AppContext';
import { devicesFromLimitError } from '../lib/device';
import { isCode, notifyCode, notifyError } from '../lib/errors';
import { takeGoogleNext } from '../lib/googleLogin';
import { api } from '../lib/supabase';
import type { SessionUser, UserDevice } from '../lib/types';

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
  const [limitDevices, setLimitDevices] = useState<UserDevice[] | null>(null);
  const [claimBusy, setClaimBusy] = useState(false);

  function afterLogin(u: SessionUser) {
    // บัญชีจาก Google มีอีเมลจริงอยู่แล้ว แต่ยังต้องกรอกวันเกิดก่อนใช้งาน (ถ้ายังไม่มี)
    if (!u.birth_date) {
      nav(`/auth/complete?next=${encodeURIComponent(nextRef.current)}`, { replace: true });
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
      else notifyCode('AUTH-024');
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
      clearAuthParamsFromUrl();
      if (isCode(err, 'AUTH-014')) {
        let devices = devicesFromLimitError(err);
        if (!devices.length && api.listDevices) {
          try {
            devices = await api.listDevices();
          } catch {
            /* แสดงรายการว่าง */
          }
        }
        setLimitDevices(devices);
        toast.info('เลือกเครื่องที่จะออกจากระบบเพื่อใช้เครื่องนี้');
        return;
      }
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

  async function onPickDevice(deviceId: string) {
    if (!api.replaceDeviceSlot) {
      notifyCode('SYS-015');
      return;
    }
    setClaimBusy(true);
    try {
      const u = await api.replaceDeviceSlot(deviceId);
      await applySession(u);
      setLimitDevices(null);
      afterLogin(u);
    } catch (err) {
      notifyError(err);
    } finally {
      setClaimBusy(false);
    }
  }

  async function onCancelClaim() {
    setClaimBusy(true);
    try {
      await api.abortDeviceClaim?.();
    } catch {
      /* ไม่เป็นไร */
    } finally {
      setLimitDevices(null);
      setClaimBusy(false);
      nav('/auth/login', { replace: true });
    }
  }

  return (
    <>
      <PageLoading label="กำลังเข้าสู่ระบบด้วย Google…" />
      <DeviceLimitSheet
        open={limitDevices !== null}
        devices={limitDevices ?? []}
        busy={claimBusy}
        onPick={(id) => { void onPickDevice(id); }}
        onCancel={() => { void onCancelClaim(); }}
      />
    </>
  );
}
