import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { PageLoading } from '../components/PageLoading';
import { DeviceLimitSheet } from '../components/DeviceLimitSheet';
import { toast } from '../components/Toast';
import { useApp } from '../context/AppContext';
import { devicesFromLimitError } from '../lib/device';
import { isCode, notifyCode, notifyError, type ErrorCode } from '../lib/errors';
import { parseLineCallbackHash, takeLineClientNonce, type LineCallbackParams } from '../lib/lineClient';
import { hasRealEmail } from '../lib/realEmail';
import { api } from '../lib/supabase';
import type { SessionUser, UserDevice } from '../lib/types';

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
  const [limitDevices, setLimitDevices] = useState<UserDevice[] | null>(null);
  const [claimBusy, setClaimBusy] = useState(false);

  function afterLogin(u: SessionUser) {
    // บัญชีใหม่จาก LINE ต้องกรอกวันเกิด + ยอมรับข้อกำหนดก่อนใช้งาน
    if (isNewRef.current || (!u.birth_date && !hasRealEmail(u.email))) {
      nav(`/auth/line/complete?next=${encodeURIComponent(nextRef.current)}`, { replace: true });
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
    const p = parseLineCallbackHash(window.location.hash);
    // ลบโทเค็นออกจาก URL ทันที
    window.history.replaceState(null, '', window.location.pathname);
    void run(p);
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
      <PageLoading label="กำลังเข้าสู่ระบบด้วย LINE…" />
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
