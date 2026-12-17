import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Topbar } from '../components/Topbar';
import { ThemeToggle } from '../components/ThemeToggle';
import { BrandLogo } from '../components/BrandAssets';
import { PasswordInput } from '../components/PasswordInput';
import { PasswordStrengthMeter } from '../components/PasswordStrengthMeter';
import { IconCheck } from '../components/icons';
import { toast } from '../components/Toast';
import { useApp } from '../context/AppContext';
import { passwordClient, isMockMode } from '../lib/supabase';
import { evaluatePassword } from '../lib/passwordStrength';
import { MockBanner } from '../components/MockBanner';
import { toAppError } from '../lib/errors/translate';
import { appErr, notifyError, notifyCode } from '../lib/errors';

export function ResetPasswordPage() {
  const { isMock } = useApp();
  const nav = useNavigate();
  const [ready, setReady] = useState(isMockMode);
  const [checking, setChecking] = useState(!isMockMode);
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [attempted, setAttempted] = useState(false);

  const strength = evaluatePassword(password);
  const mismatch = confirm.length > 0 && confirm !== password;

  useEffect(() => {
    if (isMockMode) {
      setReady(true);
      setChecking(false);
      return;
    }
    if (!passwordClient) {
      setReady(false);
      setChecking(false);
      return;
    }

    let cancelled = false;
    let settled = false;

    const finish = (ok: boolean) => {
      if (cancelled || settled) return;
      settled = true;
      setReady(ok);
      setChecking(false);
    };

    // detectSessionInUrl is async — do not trust a single immediate getSession().
    void passwordClient.auth.getSession().then(({ data }) => {
      if (data.session) finish(true);
    }).catch(() => undefined);

    const { data: sub } = passwordClient.auth.onAuthStateChange((event, session) => {
      if (!session) return;
      if (
        event === 'PASSWORD_RECOVERY'
        || event === 'SIGNED_IN'
        || event === 'INITIAL_SESSION'
        || event === 'TOKEN_REFRESHED'
      ) {
        finish(true);
      }
    });

    const timer = window.setTimeout(() => finish(false), 8000);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      sub.subscription.unsubscribe();
    };
  }, []);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setAttempted(true);
    if (!strength.acceptable) {
      notifyCode('VAL-007');
      document.getElementById('new-pass')?.focus();
      return;
    }
    if (password !== confirm) {
      notifyCode('VAL-006');
      return;
    }
    setBusy(true);
    try {
      if (!isMockMode) {
        if (!passwordClient) throw appErr('SYS-015');
        const { error } = await passwordClient.auth.updateUser({ password });
        if (error) throw toAppError(error, { scope: 'change_password' });
        await passwordClient.auth.signOut({ scope: 'local' }).catch(() => undefined);
      }
      setDone(true);
      toast.ok('ตั้งรหัสผ่านใหม่แล้ว');
    } catch (err) {
      notifyError(err);
    } finally {
      setBusy(false);
    }
  }

  if (checking) {
    return (
      <div className="auth-screen">
        <Topbar title="ตั้งรหัสผ่านใหม่" showCoin={false} transparent right={<ThemeToggle compact />} />
        <div className="pad form-narrow muted">กำลังตรวจสอบลิงก์รีเซ็ต…</div>
      </div>
    );
  }

  if (!ready && !isMock) {
    return (
      <div className="auth-screen">
        <Topbar title="ตั้งรหัสผ่านใหม่" back="/auth/forgot" showCoin={false} transparent right={<ThemeToggle compact />} />
        <div className="pad form-narrow">
          <div className="card auth-reset-card">
            <p style={{ fontWeight: 700, marginBottom: 8 }}>ลิงก์หมดอายุหรือยังไม่เปิดจากอีเมล</p>
            <p className="muted" style={{ fontSize: 14, lineHeight: 1.6 }}>
              ขอลิงก์ใหม่แล้วเปิดอีเมลฉบับล่าสุด ลิงก์ใช้ได้ครั้งเดียว
            </p>
            <Link to="/auth/forgot" className="btn btn-primary btn-block" style={{ marginTop: 16 }}>
              ขอลิงก์ใหม่
            </Link>
            <Link to="/auth/login" className="btn btn-ghost btn-block" style={{ marginTop: 8 }}>
              กลับเข้าสู่ระบบ
            </Link>
          </div>
        </div>
      </div>
    );
  }

  if (done) {
    return (
      <div className="auth-screen">
        <Topbar title="ตั้งรหัสผ่านใหม่" showCoin={false} transparent right={<ThemeToggle compact />} />
        <div className="pad form-narrow">
          <div className="forgot-sent">
            <div className="icon" aria-hidden><IconCheck size={28} /></div>
            <h1 style={{ fontSize: 20, marginBottom: 8, fontFamily: 'var(--font-head)' }}>รหัสผ่านอัปเดตแล้ว</h1>
            <p style={{ fontSize: 14, color: 'var(--text-muted)', lineHeight: 1.65 }}>
              ใช้รหัสผ่านใหม่เพื่อเข้าสู่ระบบได้ทันที
            </p>
            <button
              type="button"
              className="btn btn-primary btn-block"
              style={{ marginTop: 20 }}
              onClick={() => nav('/auth/login')}
            >
              ไปหน้าเข้าสู่ระบบ
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="auth-screen">
      <Topbar
        title="ตั้งรหัสผ่านใหม่"
        back="/auth/login"
        showCoin={false}
        transparent
        right={<ThemeToggle compact />}
      />
      <div className="pad form-narrow auth-screen-panel">
        <div className="auth-hero">
          <BrandLogo size="xl" />
          <h1 className="auth-hero-title">ตั้งรหัสผ่านใหม่</h1>
          <p className="auth-hero-sub">เลือกรหัสผ่านที่จำง่ายและปลอดภัยสำหรับบัญชีนี้</p>
        </div>
        {isMock && <div className="mb-3"><MockBanner>โหมด mock · ไม่เชื่อมอีเมลจริง</MockBanner></div>}
        <form onSubmit={(e) => { void onSubmit(e); }}>
          <div className="field">
            <label htmlFor="new-pass">รหัสผ่านใหม่</label>
            <PasswordInput
              id="new-pass"
              required
              minLength={8}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="เช่น Abcdef1!"
              autoComplete="new-password"
            />
            <PasswordStrengthMeter password={password} strength={strength} forceShow={attempted} />
          </div>
          <div className="field">
            <label htmlFor="new-pass2">ยืนยันรหัสผ่าน</label>
            <PasswordInput
              id="new-pass2"
              required
              minLength={8}
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
              placeholder="พิมพ์รหัสผ่านอีกครั้ง"
              autoComplete="new-password"
              aria-invalid={mismatch || undefined}
            />
            {mismatch && <p className="field-hint danger">รหัสผ่านไม่ตรงกัน</p>}
          </div>
          <button type="submit" className="btn btn-primary btn-block" disabled={busy} style={{ marginTop: 8 }}>
            {busy ? 'กำลังบันทึก…' : 'บันทึกรหัสผ่านใหม่'}
          </button>
        </form>
      </div>
    </div>
  );
}
