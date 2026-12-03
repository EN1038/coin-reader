import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Topbar } from '../components/Topbar';
import { ThemeToggle } from '../components/ThemeToggle';
import { useApp, pendingEmailFromError } from '../context/AppContext';
import { isCode, notifyError, notifyCode } from '../lib/errors';
import { MockBanner } from '../components/MockBanner';
import { BrandLogo } from '../components/BrandAssets';
import { PasswordInput } from '../components/PasswordInput';
import { Checkbox } from '../components/Checkbox';
import { BirthDateField, type BirthDateValue } from '../components/BirthDateField';
import { LineLoginButton } from '../components/LineLoginButton';
import { GoogleLoginButton } from '../components/GoogleLoginButton';
import { isGoogleLoginEnabled } from '../lib/googleFlag';
import { IconArrowRight, IconCheck, IconUserPlus } from '../components/icons';
import { toast } from '../components/Toast';
import { evaluatePassword } from '../lib/passwordStrength';

export function SignupPage() {
  const { signup, isMock } = useApp();
  const nav = useNavigate();
  const [sp] = useSearchParams();
  const next = sp.get('next') || '/';
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [birth, setBirth] = useState<BirthDateValue>({ iso: '', ok: false, error: null, isAdult: false });
  const { iso: birthIso, ok: birthOk, error: birthError, isAdult } = birth;
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [busy, setBusy] = useState(false);

  const strength = evaluatePassword(password);
  const confirmMismatch = confirmPassword.length > 0 && confirmPassword !== password;

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!strength.acceptable) {
      notifyCode('VAL-007');
      return;
    }
    if (password !== confirmPassword) {
      notifyCode('VAL-006');
      return;
    }
    if (!birthOk || !birthIso) {
      notifyCode(birthError ?? 'VAL-008');
      return;
    }
    if (!acceptedTerms) {
      notifyCode('VAL-010');
      return;
    }
    setBusy(true);
    try {
      await signup(email, password, name, birthIso);
      toast.ok(isAdult ? 'สมัครสำเร็จ' : 'สมัครสำเร็จ · บัญชีนี้เข้าคอนเทนต์ 18+ ไม่ได้');
      nav(next);
    } catch (err) {
      const pending = pendingEmailFromError(err) || (isCode(err, 'AUTH-002') ? email.trim() : null);
      if (pending) {
        toast.ok('สมัครแล้ว — กรุณายืนยันอีเมล');
        nav(`/auth/verify?email=${encodeURIComponent(pending)}&next=${encodeURIComponent(next)}`);
        return;
      }
      notifyError(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="auth-screen">
      <Topbar
        title="สมัครสมาชิก"
        back={next}
        showCoin={false}
        transparent
        right={<ThemeToggle compact />}
      />
      <div className="pad form-narrow auth-screen-panel">
        <div className="auth-hero">
          <BrandLogo size="xl" />
          <h1 className="auth-hero-title">สมัครสมาชิก</h1>
          <p className="auth-hero-sub">สร้างบัญชีเพื่อปลดล็อกตอนและเริ่มต้นการอ่าน</p>
        </div>
        {isMock && <div className="mb-3"><MockBanner>สมัครใน mock เก็บในเครื่องคุณเท่านั้น</MockBanner></div>}
        <form onSubmit={(e) => { void onSubmit(e); }}>
          <div className="field">
            <label htmlFor="name">ชื่อที่แสดง</label>
            <input
              id="name"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="เช่น นักอ่านคนโปรด"
              autoComplete="nickname"
            />
          </div>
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
              minLength={8}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="เช่น Abcdef1!"
              autoComplete="new-password"
            />
            <div
              className={`pw-strength pw-strength-${strength.score}`}
              aria-live="polite"
            >
              <div className="pw-strength-head">
                <span>ระดับความปลอดภัย</span>
                <strong>{strength.label}</strong>
              </div>
              <div className="pw-strength-track" aria-hidden>
                <div className="pw-strength-fill" style={{ width: `${strength.percent}%` }} />
              </div>
              <ul className="pw-strength-checks">
                {strength.checks.map((c) => (
                  <li key={c.id} className={c.ok ? 'ok' : ''}>
                    <IconCheck size={14} className="pw-check-ic" />
                    <span>{c.label}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
          <div className="field">
            <label htmlFor="confirmPassword">ยืนยันรหัสผ่าน</label>
            <PasswordInput
              id="confirmPassword"
              required
              minLength={8}
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="พิมพ์รหัสผ่านอีกครั้ง"
              autoComplete="new-password"
              aria-invalid={confirmMismatch || undefined}
            />
            {confirmMismatch && (
              <p className="field-hint danger">รหัสผ่านไม่ตรงกัน</p>
            )}
          </div>
          <BirthDateField onChange={setBirth} />
          <Checkbox
            checked={acceptedTerms}
            onChange={setAcceptedTerms}
            className="writer-terms auth-adult-check"
            aria-label="ยอมรับข้อกำหนดและนโยบายความเป็นส่วนตัว"
          >
            ฉันยอมรับ{' '}
            <Link to="/legal/tos" target="_blank" rel="noopener noreferrer">ข้อกำหนดการใช้</Link>
            {' '}และ{' '}
            <Link to="/legal/privacy" target="_blank" rel="noopener noreferrer">นโยบายความเป็นส่วนตัว</Link>
          </Checkbox>
          <button
            type="submit"
            className="btn btn-block auth-cta"
            disabled={busy || !strength.acceptable || confirmMismatch || !birthOk || !acceptedTerms}
          >
            {busy ? (
              'กำลังสมัคร…'
            ) : (
              <>
                <IconUserPlus size={20} className="auth-cta-ic" />
                <span>สมัครสมาชิก</span>
                <IconArrowRight size={18} className="auth-cta-arrow" />
              </>
            )}
          </button>
        </form>
        <div className="auth-social">
          <GoogleLoginButton next={next} label="สมัครด้วย Google" withDivider disabled={busy} />
          <LineLoginButton next={next} label="สมัครด้วย LINE" withDivider={!isGoogleLoginEnabled()} disabled={busy} />
        </div>
        <p className="auth-footer muted">
          มีบัญชีแล้ว? <Link to="/auth/login">เข้าสู่ระบบ</Link>
        </p>
      </div>
    </div>
  );
}
