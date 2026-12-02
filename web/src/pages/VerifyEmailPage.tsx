import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Topbar } from '../components/Topbar';
import { ThemeToggle } from '../components/ThemeToggle';
import { DeviceLimitSheet } from '../components/DeviceLimitSheet';
import { useApp, errMessage } from '../context/AppContext';
import { toAppError } from '../lib/errors/translate';
import { MockBanner } from '../components/MockBanner';
import { BrandLogo } from '../components/BrandAssets';
import { IconCheck, IconMail } from '../components/icons';
import { toast } from '../components/Toast';
import { api } from '../lib/supabase';
import { devicesFromLimitError } from '../lib/device';
import { ApiError } from '../lib/types';
import type { UserDevice } from '../lib/types';

const RESEND_COOLDOWN_SEC = 60;

export function VerifyEmailPage() {
  const { applySession, isMock } = useApp();
  const nav = useNavigate();
  const [sp] = useSearchParams();
  const next = sp.get('next') || '/';
  const emailParam = (sp.get('email') || '').trim();

  const [email, setEmail] = useState(emailParam);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const [autoSent, setAutoSent] = useState(false);
  const [limitDevices, setLimitDevices] = useState<UserDevice[] | null>(null);
  const [claimBusy, setClaimBusy] = useState(false);

  useEffect(() => {
    if (emailParam) setEmail(emailParam);
  }, [emailParam]);

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = window.setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => window.clearTimeout(t);
  }, [cooldown]);

  const sendOtp = useCallback(async (target: string, silent?: boolean) => {
    const normalized = target.trim();
    if (!normalized) {
      toast.error('กรุณากรอกอีเมล');
      return false;
    }
    if (!api.requestEmailOtp) {
      toast.error('ระบบยังไม่รองรับ OTP');
      return false;
    }
    try {
      await api.requestEmailOtp(normalized);
    } catch (err) {
      const e = toAppError(err, { scope: 'otp' });
      // AUTH-006 = ไม่มีบัญชี/อีเมลไม่ถูกต้อง: ตอบเหมือนกรณีส่งสำเร็จ (กัน account enumeration)
      if (e.code !== 'AUTH-006') throw e;
      toast.info(e.display);
      setCooldown(RESEND_COOLDOWN_SEC);
      return true;
    }
    setCooldown(RESEND_COOLDOWN_SEC);
    if (!silent) {
      toast.ok(isMock ? 'ส่งรหัสแล้ว (mock · ใช้ 123456)' : 'ส่งรหัสไปที่อีเมลแล้ว');
    }
    return true;
  }, [isMock]);

  // Auto-send once when landing with an email (e.g. after signup)
  useEffect(() => {
    if (autoSent || !emailParam || !api.requestEmailOtp) return;
    setAutoSent(true);
    void sendOtp(emailParam, true)
      .then((ok) => {
        if (ok) {
          toast.info(isMock ? 'รหัส mock คือ 123456' : 'ส่งรหัสยืนยันไปที่อีเมลแล้ว');
        }
      })
      .catch((err) => {
        toast.error(errMessage(err));
      });
  }, [autoSent, emailParam, sendOtp, isMock]);

  async function onResend() {
    if (cooldown > 0 || busy) return;
    setBusy(true);
    try {
      await sendOtp(email);
    } catch (err) {
      toast.error(errMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    const normalized = email.trim();
    const token = code.trim();
    if (!normalized) {
      toast.error('กรุณากรอกอีเมล');
      return;
    }
    if (!/^\d{6}$/.test(token)) {
      toast.error('กรอกรหัส 6 หลักจากอีเมล');
      return;
    }
    if (!api.verifyEmailOtp) {
      toast.error('ระบบยังไม่รองรับ OTP');
      return;
    }
    setBusy(true);
    try {
      const u = await api.verifyEmailOtp(normalized, token);
      await applySession(u);
      toast.ok('ยืนยันอีเมลสำเร็จ');
      nav(next);
    } catch (err) {
      if (err instanceof ApiError && err.code === 'DEVICE_LIMIT') {
        let devices = devicesFromLimitError(err);
        if (!devices.length && api.listDevices) {
          try {
            devices = await api.listDevices();
          } catch {
            // keep empty
          }
        }
        setLimitDevices(devices);
        toast.info('เลือกเครื่องที่จะออกจากระบบเพื่อใช้เครื่องนี้');
        return;
      }
      toast.error(errMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function onPickDevice(deviceId: string) {
    if (!api.replaceDeviceSlot) {
      toast.error('ระบบยังไม่รองรับการสลับอุปกรณ์');
      return;
    }
    setClaimBusy(true);
    try {
      const u = await api.replaceDeviceSlot(deviceId);
      await applySession(u);
      setLimitDevices(null);
      toast.ok('ยืนยันอีเมลสำเร็จ');
      nav(next);
    } catch (e) {
      toast.error(errMessage(e));
    } finally {
      setClaimBusy(false);
    }
  }

  async function onCancelClaim() {
    setClaimBusy(true);
    try {
      await api.abortDeviceClaim?.();
    } catch {
      // ignore
    } finally {
      setLimitDevices(null);
      setClaimBusy(false);
    }
  }

  return (
    <div className="auth-screen">
      <Topbar
        title="ยืนยันอีเมล"
        back="/auth/login"
        showCoin={false}
        transparent
        right={<ThemeToggle compact />}
      />
      <div className="pad form-narrow auth-screen-panel">
        <div className="auth-hero">
          <BrandLogo size="xl" />
          <h1 className="auth-hero-title">ยืนยันอีเมล</h1>
          <p className="auth-hero-sub">
            กรอกรหัส 6 หลักที่ส่งไปยังอีเมลของคุณ
          </p>
        </div>
        {isMock && (
          <div className="mb-3">
            <MockBanner>mock · รหัส OTP คือ 123456</MockBanner>
          </div>
        )}
        <form onSubmit={(e) => { void onSubmit(e); }}>
          <div className="field">
            <label htmlFor="verify-email">อีเมล</label>
            <input
              id="verify-email"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="name@email.com"
              autoComplete="email"
              readOnly={Boolean(emailParam)}
            />
          </div>
          <div className="field">
            <label htmlFor="verify-code">รหัส OTP</label>
            <input
              id="verify-code"
              type="text"
              inputMode="numeric"
              pattern="[0-9]{6}"
              maxLength={6}
              required
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
              placeholder="000000"
              autoComplete="one-time-code"
              aria-describedby="verify-code-hint"
            />
            <p id="verify-code-hint" style={{ marginTop: 8, fontSize: 13, color: 'var(--text-muted)' }}>
              รหัสหมดอายุได้ — กดส่งอีกครั้งถ้าไม่ได้รับ
            </p>
          </div>
          <button type="submit" className="btn btn-block auth-cta" disabled={busy}>
            {busy ? (
              'กำลังยืนยัน…'
            ) : (
              <>
                <IconCheck size={20} className="auth-cta-ic" />
                <span>ยืนยันอีเมล</span>
              </>
            )}
          </button>
        </form>
        <button
          type="button"
          className="btn btn-ghost btn-block"
          style={{ marginTop: 12 }}
          disabled={busy || cooldown > 0}
          onClick={() => { void onResend(); }}
        >
          <IconMail size={18} className="auth-cta-ic" />
          <span>
            {cooldown > 0 ? `ส่งรหัสอีกครั้งใน ${cooldown}s` : 'ส่งรหัสอีกครั้ง'}
          </span>
        </button>
        <p className="center muted mt-4" style={{ fontSize: 14 }}>
          <Link to={`/auth/login?next=${encodeURIComponent(next)}`} style={{ fontWeight: 600 }}>
            กลับเข้าสู่ระบบ
          </Link>
        </p>
      </div>

      <DeviceLimitSheet
        open={limitDevices !== null}
        devices={limitDevices ?? []}
        busy={claimBusy}
        onPick={(id) => { void onPickDevice(id); }}
        onCancel={() => { void onCancelClaim(); }}
      />
    </div>
  );
}
