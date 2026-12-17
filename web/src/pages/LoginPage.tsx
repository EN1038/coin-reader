import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Topbar } from '../components/Topbar';
import { ThemeToggle } from '../components/ThemeToggle';
import { useApp, pendingEmailFromError } from '../context/AppContext';
import { isCode, notifyError } from '../lib/errors';
import { MockBanner } from '../components/MockBanner';
import { BrandLogo } from '../components/BrandAssets';
import { PasswordInput } from '../components/PasswordInput';
import { LineLoginButton } from '../components/LineLoginButton';
import { GoogleLoginButton } from '../components/GoogleLoginButton';
import { isGoogleLoginEnabled } from '../lib/googleFlag';
import { IconLogIn } from '../components/icons';
import { toast } from '../components/Toast';
import { warmupCaptcha } from '../lib/captcha';
export function LoginPage() {
  const { login, isMock } = useApp();
  const nav = useNavigate();
  const [sp] = useSearchParams();
  const next = sp.get('next') || '/';
  const [email, setEmail] = useState(isMock ? 'demo@example.com' : '');
  const [password, setPassword] = useState(isMock ? 'demo1234' : '');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    warmupCaptcha();
  }, []);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await login(email, password);
      nav(next);
    } catch (err) {
      const pending = pendingEmailFromError(err)
        || (isCode(err, 'AUTH-002') ? email.trim() : null);
      if (pending) {
        toast.info('บัญชียังไม่ยืนยันอีเมล — กรอกรหัส OTP');
        nav(`/auth/verify?email=${encodeURIComponent(pending)}&next=${encodeURIComponent(next)}`);
        return;
      }
      // AUTH-014 (เครื่องที่ 6) แสดงเป็นข้อความ ไม่มีหน้าเลือกเครื่องแล้ว
      notifyError(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="auth-screen">
      <Topbar
        title="เข้าสู่ระบบ"
        back="/"
        showCoin={false}
        transparent
        right={<ThemeToggle compact />}
      />
      <div className="pad form-narrow auth-screen-panel">
        <div className="auth-hero">
          <BrandLogo size="xl" />
          <h1 className="auth-hero-title">เข้าสู่ระบบ</h1>
          <p className="auth-hero-sub">อ่านคอมมิค · ปลดล็อกตอนด้วยเหรียญ</p>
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
            <p className="login-field-links" style={{ justifyContent: 'flex-end' }}>
              <Link to="/auth/forgot" style={{ fontWeight: 600 }}>ลืมรหัสผ่าน?</Link>
            </p>
          </div>
          <button type="submit" className="btn btn-block auth-cta" disabled={busy}>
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
        <div className="auth-social">
          <GoogleLoginButton next={next} withDivider disabled={busy} />
          <LineLoginButton next={next} withDivider={!isGoogleLoginEnabled()} disabled={busy} />
        </div>
        <p className="auth-footer muted">
          ยังไม่มีบัญชี? <Link to={`/auth/signup?next=${encodeURIComponent(next)}`}>สมัคร</Link>
        </p>
      </div>
    </div>
  );
}
