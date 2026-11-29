import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Topbar } from '../components/Topbar';
import { ThemeToggle } from '../components/ThemeToggle';
import { BrandLogo } from '../components/BrandAssets';
import { PasswordInput } from '../components/PasswordInput';
import { IconCheck } from '../components/icons';
import { toast } from '../components/Toast';
import { useApp, errMessage } from '../context/AppContext';
import { api, getSupabase, isMockMode } from '../lib/supabase';
import { evaluatePassword } from '../lib/passwordStrength';
import { MockBanner } from '../components/MockBanner';

export function ResetPasswordPage() {
  const { isMock, refresh } = useApp();
  const nav = useNavigate();
  const [ready, setReady] = useState(isMockMode);
  const [checking, setChecking] = useState(!isMockMode);
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

  const strength = evaluatePassword(password);
  const mismatch = confirm.length > 0 && confirm !== password;

  useEffect(() => {
    if (isMockMode) {
      setReady(true);
      setChecking(false);
      return;
    }
    const client = getSupabase();
    if (!client) {
      setChecking(false);
      return;
    }

    let cancelled = false;
    let settled = false;

    const markReady = () => {
      if (cancelled || settled) return;
      settled = true;
      setReady(true);
      setChecking(false);
    };

    void client.auth.getSession().then(({ data }) => {
      if (data.session) markReady();
    });

    const { data: sub } = client.auth.onAuthStateChange((event, session) => {
      if (event === 'PASSWORD_RECOVERY' || (session && (event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED'))) {
        markReady();
      }
    });

    const timer = window.setTimeout(() => {
      if (!cancelled && !settled) setChecking(false);
    }, 2500);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      sub.subscription.unsubscribe();
    };
  }, []);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!strength.acceptable) {
      toast.error('ตั้งรหัสผ่านให้ครบเงื่อนไขความปลอดภัยก่อน');
      return;
    }
    if (password !== confirm) {
      toast.error('รหัสผ่านทั้งสองช่องไม่ตรงกัน');
      return;
    }
    setBusy(true);
    try {
      if (api.updatePassword) {
        await api.updatePassword(password);
      } else if (isMockMode) {
        setDone(true);
        return;
      } else {
        throw new Error('ไม่รองรับ');
      }
      await refresh();
      setDone(true);
      toast.ok('ตั้งรหัสผ่านใหม่แล้ว');
    } catch (err) {
      toast.error(errMessage(err));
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
          <div className="card">
            <p style={{ fontWeight: 700, marginBottom: 8 }}>ลิงก์หมดอายุหรือยังไม่เปิดจากอีเมล</p>
            <p className="muted" style={{ fontSize: 14, lineHeight: 1.6 }}>
              เปิดลิงก์รีเซ็ตจากอีเมลอีกครั้ง หรือขอลิงก์ใหม่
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
            <div className={`pw-strength pw-strength-${strength.score}`} aria-live="polite">
              <div className="pw-strength-head">
                <span>ระดับความปลอดภัย</span>
                <strong>{strength.label}</strong>
              </div>
              <div className="pw-strength-track" aria-hidden>
                <div className="pw-strength-fill" style={{ width: `${strength.percent}%` }} />
              </div>
            </div>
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
