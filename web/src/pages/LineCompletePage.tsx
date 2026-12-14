import { useEffect, useState } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { Topbar } from '../components/Topbar';
import { ThemeToggle } from '../components/ThemeToggle';
import { BrandLogo } from '../components/BrandAssets';
import { BirthDateField, type BirthDateValue } from '../components/BirthDateField';
import { Checkbox } from '../components/Checkbox';
import { TextInput } from '../components/TextInput';
import { IconArrowRight, IconCheck } from '../components/icons';
import { PageLoading } from '../components/PageLoading';
import { toast } from '../components/Toast';
import { useApp } from '../context/AppContext';
import { notifyCode, notifyError } from '../lib/errors';
import { needsProfileCompletion, safeProfileNext } from '../lib/profileCompletion';
import { hasRealEmail } from '../lib/realEmail';
import { api } from '../lib/supabase';

/** หลังสมัครด้วย Google / LINE: ตั้งชื่อที่แสดง + วันเกิด (กติกาเดียวกับสมัครด้วยอีเมล) + ยอมรับข้อกำหนด */
export function LineCompletePage() {
  const { user, loading, applySession } = useApp();
  const nav = useNavigate();
  const [sp] = useSearchParams();
  const next = safeProfileNext(sp.get('next'));

  const [name, setName] = useState('');
  const [birth, setBirth] = useState<BirthDateValue>({ iso: '', ok: false, error: null, isAdult: false });
  const [accepted, setAccepted] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (user && !name) setName(user.display_name);
    // เติมชื่อจาก LINE / Google ครั้งแรกเท่านั้น
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id]);

  if (loading) return <PageLoading />;
  if (!user) return <Navigate to={`/auth/login?next=${encodeURIComponent(next)}`} replace />;
  if (!needsProfileCompletion(user)) return <Navigate to={next} replace />;

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!api.completeLineProfile) {
      notifyCode('SYS-015');
      return;
    }
    if (!birth.ok || !birth.iso) {
      notifyCode(birth.error ?? 'VAL-008');
      return;
    }
    if (!accepted) {
      notifyCode('VAL-010');
      return;
    }
    setBusy(true);
    try {
      const u = await api.completeLineProfile({ display_name: name, birth_date: birth.iso });
      await applySession(u);
      toast.ok(birth.isAdult ? 'ตั้งค่าบัญชีเรียบร้อย' : 'ตั้งค่าบัญชีเรียบร้อย · บัญชีนี้เข้าคอนเทนต์ 18+ ไม่ได้');
      nav(next, { replace: true });
    } catch (err) {
      notifyError(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="auth-screen">
      <Topbar title="ข้อมูลบัญชี" back={false} showCoin={false} transparent right={<ThemeToggle compact />} />
      <div className="pad form-narrow auth-screen-panel">
        <div className="auth-hero">
          <BrandLogo size="xl" />
          <h1 className="auth-hero-title">ยินดีต้อนรับ</h1>
          <p className="auth-hero-sub">เข้าสู่ระบบสำเร็จ กรอกข้อมูลอีกนิดเพื่อเริ่มใช้งาน</p>
        </div>
        <form onSubmit={(e) => { void onSubmit(e); }}>
          <div className="field">
            <label htmlFor="line-name">ชื่อที่แสดง</label>
            <TextInput
              id="line-name"
              required
              maxLength={80}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="เช่น นักอ่านคนโปรด"
              autoComplete="nickname"
            />
          </div>
          <BirthDateField onChange={setBirth} />
          <Checkbox
            checked={accepted}
            onChange={setAccepted}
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
            disabled={busy || !name.trim() || !birth.ok || !accepted}
          >
            {busy ? (
              'กำลังบันทึก…'
            ) : (
              <>
                <IconCheck size={20} className="auth-cta-ic" />
                <span>เริ่มใช้งาน</span>
                <IconArrowRight size={18} className="auth-cta-arrow" />
              </>
            )}
          </button>
        </form>
        {!hasRealEmail(user.email) && (
          <p className="auth-footer muted">
            ผูกอีเมลได้ภายหลังที่ ตั้งค่า &gt; LINE และอีเมล (จำเป็นก่อนถอนเงินหรือสมัคร Creator)
          </p>
        )}
      </div>
    </div>
  );
}
