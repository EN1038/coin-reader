import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Topbar } from '../components/Topbar';
import { ThemeToggle } from '../components/ThemeToggle';
import { DeviceLimitSheet } from '../components/DeviceLimitSheet';
import { useApp, errMessage, pendingEmailFromError } from '../context/AppContext';
import { ApiError } from '../lib/types';
import type { UserDevice } from '../lib/types';
import { devicesFromLimitError } from '../lib/device';
import { MockBanner } from '../components/MockBanner';
import { BrandLogo } from '../components/BrandAssets';
import { PasswordInput } from '../components/PasswordInput';
import { IconGoogle, IconLine, IconLogIn } from '../components/icons';
import { toast } from '../components/Toast';
import { api } from '../lib/supabase';

export function LoginPage() {
  const { login, applySession, isMock } = useApp();
  const nav = useNavigate();
  const [sp] = useSearchParams();
  const next = sp.get('next') || '/';
  const [email, setEmail] = useState(isMock ? 'demo@example.com' : '');
  const [password, setPassword] = useState(isMock ? 'demo1234' : '');
  const [busy, setBusy] = useState(false);
  const [limitDevices, setLimitDevices] = useState<UserDevice[] | null>(null);
  const [claimBusy, setClaimBusy] = useState(false);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await login(email, password);
      nav(next);
    } catch (err) {
      const pending = pendingEmailFromError(err)
        || (err instanceof ApiError && err.code === 'EMAIL_PENDING' ? email.trim() : null);
      if (pending) {
        toast.info('บัญชียังไม่ยืนยันอีเมล — กรอกรหัส OTP');
        nav(`/auth/verify?email=${encodeURIComponent(pending)}&next=${encodeURIComponent(next)}`);
        return;
      }
      if (err instanceof ApiError && err.code === 'DEVICE_LIMIT') {
        let devices = devicesFromLimitError(err);
        if (!devices.length && api.listDevices) {
          try {
            devices = await api.listDevices();
          } catch {
            // keep empty — sheet shows fallback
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
      toast.ok('เข้าสู่ระบบแล้ว');
      nav(next);
    } catch (err) {
      toast.error(errMessage(err));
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
        title="เข้าสู่ระบบ"
        back={next}
        showCoin={false}
        transparent
        right={<ThemeToggle compact />}
      />
      <div className="pad form-narrow auth-screen-panel">
        <div className="auth-hero">
          <BrandLogo size="xl" />
          <h1 className="auth-hero-title">เข้าสู่ระบบ</h1>
          <p className="auth-hero-sub">อ่านคอมิก · ปลดล็อกตอนด้วยเหรียญ</p>
        </div>
        {isMock && (
          <div className="mb-3">
            <MockBanner>ผู้อ่าน: demo@example.com / demo1234 · Creator: writer@example.com / demo1234</MockBanner>
          </div>
        )}
        <form onSubmit={onSubmit}>
          <div className="field">
            <label htmlFor="email">อีเมล</label>
            <input
              id="email"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="name@email.com"
              autoComplete="email"
            />
          </div>
          <div className="field">
            <label htmlFor="password">รหัสผ่าน</label>
            <PasswordInput
              id="password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="รหัสผ่านของคุณ"
              autoComplete="current-password"
            />
            <p className="login-field-links">
              <Link
                to={`/auth/verify?email=${encodeURIComponent(email.trim())}&next=${encodeURIComponent(next)}`}
                style={{ fontWeight: 600 }}
              >
                ยืนยันอีเมลด้วย OTP
              </Link>
              <Link to="/auth/forgot" style={{ fontWeight: 600 }}>ลืมรหัสผ่าน?</Link>
            </p>
          </div>
          <button type="submit" className="btn btn-block auth-cta" disabled={busy || claimBusy}>
            {busy ? (
              'กำลังเข้าสู่ระบบ…'
            ) : (
              <>
                <IconLogIn size={20} className="auth-cta-ic" />
                <span>เข้าสู่ระบบ</span>
              </>
            )}
          </button>
        </form>
        <div className="stack mt-4 auth-oauth">
          <button type="button" className="btn btn-ghost btn-block auth-oauth-btn" onClick={() => alert('ยังไม่เชื่อมต่อ Google ใน MVP mock')}>
            <IconGoogle size={20} className="auth-oauth-ic" />
            <span>ดำเนินการต่อด้วย Google</span>
          </button>
          <button type="button" className="btn btn-ghost btn-block auth-oauth-btn" onClick={() => alert('ยังไม่เชื่อมต่อ LINE ใน MVP mock')}>
            <IconLine size={20} className="auth-oauth-ic" />
            <span>ดำเนินการต่อด้วย LINE</span>
          </button>
        </div>
        <p className="center muted mt-4" style={{ fontSize: 14 }}>
          ยังไม่มีบัญชี? <Link to={`/auth/signup?next=${encodeURIComponent(next)}`} style={{ fontWeight: 600 }}>สมัคร</Link>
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
