import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Topbar } from '../components/Topbar';
import { useApp } from '../context/AppContext';
import { api } from '../lib/supabase';
import { BrandMascot } from '../components/BrandAssets';
import { IconCheck } from '../components/icons';
import { toAppError } from '../lib/errors/translate';
import { notifyError } from '../lib/errors';
import { prepareCaptcha } from '../lib/captcha';

export function ForgotPasswordPage() {
  const { isMock } = useApp();
  const [email, setEmail] = useState(isMock ? 'demo@example.com' : '');
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  useEffect(() => prepareCaptcha(), []);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      if (api.requestPasswordReset) {
        await api.requestPasswordReset(email);
      }
      setSent(true);
    } catch (err) {
      // reset แบบเป็นกลาง: อีเมลที่ไม่มีบัญชีได้หน้า "ส่งลิงก์แล้ว" เหมือนกัน (AUTH-006)
      if (toAppError(err, { scope: 'reset' }).code === 'AUTH-006') {
        setSent(true);
        return;
      }
      notifyError(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Topbar title="ลืมรหัสผ่าน" back="/auth/login" showCoin={false} />
      {sent ? (
        <div className="content">
          <div className="forgot-sent">
            <div className="icon" aria-hidden><IconCheck size={28} /></div>
            <h1 style={{ fontSize: 20, marginBottom: 8, fontFamily: 'var(--font-head)' }}>
              {isMock ? 'ส่งลิงก์แล้ว (mock)' : 'ส่งลิงก์แล้ว'}
            </h1>
            <p style={{ fontSize: 14, color: 'var(--text-muted)', lineHeight: 1.65 }}>
              ถ้ามีบัญชีที่ <strong style={{ color: 'var(--text)' }}>{email}</strong>
              {isMock
                ? ' ระบบจำลองว่าส่งลิงก์รีเซ็ตแล้ว'
                : ' เราได้ส่งลิงก์ไปแล้ว — เปิดลิงก์จากอีเมลเพื่อตั้งรหัสใหม่ที่ /auth/reset'}
            </p>
            <Link to="/auth/login" className="btn btn-primary btn-block" style={{ marginTop: 20 }}>
              กลับเข้าสู่ระบบ
            </Link>
            <button
              type="button"
              className="btn btn-ghost btn-block"
              style={{ marginTop: 10 }}
              onClick={() => setSent(false)}
            >
              ส่งอีกครั้ง
            </button>
          </div>
        </div>
      ) : (
        <>
          <div className="auth-brand">
            <BrandMascot size="md" className="auth-brand-mascot" />
            <h1>รีเซ็ตรหัสผ่าน</h1>
            <p>
              กรอกอีเมลที่ใช้สมัคร เราจะส่งลิงก์รีเซ็ต
              {isMock ? <><br />(mock · ไม่อีเมลจริง)</> : null}
            </p>
          </div>
          <form onSubmit={(e) => { void onSubmit(e); }} className="pad" style={{ paddingTop: 12 }}>
            <div className="field">
              <label htmlFor="forgot-email">อีเมล</label>
              <input
                id="forgot-email"
                type="email"
                required
                placeholder="you@example.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                autoComplete="email"
              />
            </div>
            <button type="submit" className="btn btn-primary btn-block" style={{ marginTop: 8 }} disabled={busy}>
              {busy ? 'กำลังส่ง…' : 'ส่งลิงก์รีเซ็ต'}
            </button>
            <p style={{ fontSize: 12, color: 'var(--text-muted)', textAlign: 'center', marginTop: 16 }}>
              จำรหัสได้แล้ว?{' '}
              <Link to="/auth/login" style={{ color: 'var(--primary)', fontWeight: 600, fontFamily: 'var(--font-head)' }}>
                เข้าสู่ระบบ
              </Link>
            </p>
          </form>
        </>
      )}
    </>
  );
}
