import { useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Topbar } from '../components/Topbar';
import { ThemeToggle } from '../components/ThemeToggle';
import { useApp, errMessage, pendingEmailFromError } from '../context/AppContext';
import { ApiError } from '../lib/types';
import { MockBanner } from '../components/MockBanner';
import { BrandLogo } from '../components/BrandAssets';
import { PasswordInput } from '../components/PasswordInput';
import { Checkbox } from '../components/Checkbox';
import { Select } from '../components/Select';
import { IconArrowRight, IconCheck, IconUserPlus } from '../components/icons';
import { toast } from '../components/Toast';
import { evaluatePassword } from '../lib/passwordStrength';
import {
  ageFromBirthDate,
  bangkokYmd,
  daysInMonth,
  isAdultFromBirthDate,
  toBirthIso,
  validateSignupBirthDate,
} from '../lib/age';

const MONTHS = [
  { value: '1', label: 'มกราคม' },
  { value: '2', label: 'กุมภาพันธ์' },
  { value: '3', label: 'มีนาคม' },
  { value: '4', label: 'เมษายน' },
  { value: '5', label: 'พฤษภาคม' },
  { value: '6', label: 'มิถุนายน' },
  { value: '7', label: 'กรกฎาคม' },
  { value: '8', label: 'สิงหาคม' },
  { value: '9', label: 'กันยายน' },
  { value: '10', label: 'ตุลาคม' },
  { value: '11', label: 'พฤศจิกายน' },
  { value: '12', label: 'ธันวาคม' },
];

export function SignupPage() {
  const { signup, isMock } = useApp();
  const nav = useNavigate();
  const [sp] = useSearchParams();
  const next = sp.get('next') || '/';
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [birthDay, setBirthDay] = useState('');
  const [birthMonth, setBirthMonth] = useState('');
  const [birthYear, setBirthYear] = useState('');
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [busy, setBusy] = useState(false);

  const strength = evaluatePassword(password);
  const confirmMismatch = confirmPassword.length > 0 && confirmPassword !== password;

  const yearOpts = useMemo(() => {
    const { y } = bangkokYmd();
    const out: { value: string; label: string }[] = [];
    for (let yr = y; yr >= y - 120; yr -= 1) {
      out.push({ value: String(yr), label: String(yr) });
    }
    return out;
  }, []);

  const dayOpts = useMemo(() => {
    const y = Number(birthYear) || bangkokYmd().y;
    const m = Number(birthMonth) || 1;
    const dim = daysInMonth(y, m);
    return Array.from({ length: dim }, (_, i) => {
      const d = i + 1;
      return { value: String(d), label: String(d) };
    });
  }, [birthYear, birthMonth]);

  const birthIso = useMemo(() => {
    if (!birthDay || !birthMonth || !birthYear) return '';
    return toBirthIso(Number(birthYear), Number(birthMonth), Number(birthDay));
  }, [birthDay, birthMonth, birthYear]);

  const birthError = birthIso ? validateSignupBirthDate(birthIso) : null;
  const age = birthIso && !birthError ? ageFromBirthDate(birthIso) : null;
  const isAdult = birthIso ? isAdultFromBirthDate(birthIso) : false;
  const birthComplete = Boolean(birthDay && birthMonth && birthYear);
  const birthOk = birthComplete && !birthError;

  function onMonthOrYearChange(nextMonth: string, nextYear: string) {
    setBirthMonth(nextMonth);
    setBirthYear(nextYear);
    if (!birthDay) return;
    const dim = daysInMonth(Number(nextYear) || bangkokYmd().y, Number(nextMonth) || 1);
    if (Number(birthDay) > dim) setBirthDay(String(dim));
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!strength.acceptable) {
      toast.error('ตั้งรหัสผ่านให้ครบเงื่อนไขความปลอดภัยก่อน');
      return;
    }
    if (password !== confirmPassword) {
      toast.error('รหัสผ่านทั้งสองช่องไม่ตรงกัน');
      return;
    }
    if (!birthOk || !birthIso) {
      toast.error(birthError || 'กรอกวัน เดือน ปีเกิดให้ครบ');
      return;
    }
    if (!acceptedTerms) {
      toast.error('กรุณายอมรับข้อกำหนดและนโยบายความเป็นส่วนตัว');
      return;
    }
    setBusy(true);
    try {
      await signup(email, password, name, birthIso);
      toast.ok(isAdult ? 'สมัครสำเร็จ' : 'สมัครสำเร็จ · บัญชีนี้เข้าคอนเทนต์ 18+ ไม่ได้');
      nav(next);
    } catch (err) {
      const pending = pendingEmailFromError(err) || (err instanceof ApiError && err.code === 'EMAIL_PENDING' ? email.trim() : null);
      if (pending) {
        toast.ok('สมัครแล้ว — กรุณายืนยันอีเมล');
        nav(`/auth/verify?email=${encodeURIComponent(pending)}&next=${encodeURIComponent(next)}`);
        return;
      }
      toast.error(errMessage(err));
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
          <div className="field">
            <span id="birth-label">วัน เดือน ปีเกิด *</span>
            <div
              className="signup-birth-row"
              role="group"
              aria-labelledby="birth-label"
              style={{ display: 'grid', gridTemplateColumns: 'minmax(72px,0.7fr) minmax(120px,1.2fr) minmax(96px,1fr)', gap: 8 }}
            >
              <Select
                value={birthDay}
                options={[{ value: '', label: 'วัน' }, ...dayOpts]}
                onChange={setBirthDay}
                size="sm"
                aria-label="วันเกิด"
                placeholder="วัน"
              />
              <Select
                value={birthMonth}
                options={[{ value: '', label: 'เดือน' }, ...MONTHS]}
                onChange={(m) => onMonthOrYearChange(m, birthYear)}
                size="sm"
                aria-label="เดือนเกิด"
                placeholder="เดือน"
              />
              <Select
                value={birthYear}
                options={[{ value: '', label: 'ปี' }, ...yearOpts]}
                onChange={(y) => onMonthOrYearChange(birthMonth, y)}
                size="sm"
                aria-label="ปีเกิด"
                placeholder="ปี"
              />
            </div>
            <p id="age-note" className="field-hint muted" style={{ marginTop: 6 }}>
              หากอายุต่ำกว่า 18 ปี จะมองไม่เห็นคอนเทนต์ 18+
            </p>
            {birthComplete && birthError && (
              <p className="field-hint danger">{birthError}</p>
            )}
            {birthOk && age != null && !isAdult && (
              <p className="field-hint muted">
                อายุประมาณ {age} ปี · บัญชีนี้จะเห็นเฉพาะคอนเทนต์ทั่วไป (ไม่รวม 18+)
              </p>
            )}
            {birthOk && isAdult && age != null && (
              <p className="field-hint muted">อายุประมาณ {age} ปี · เข้าคอนเทนต์ 18+ ได้</p>
            )}
          </div>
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
        <p className="center muted mt-4" style={{ fontSize: 14 }}>
          มีบัญชีแล้ว? <Link to="/auth/login" style={{ fontWeight: 600 }}>เข้าสู่ระบบ</Link>
        </p>
      </div>
    </div>
  );
}
