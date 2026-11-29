import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { MockBanner } from '../components/MockBanner';
import { PasswordInput } from '../components/PasswordInput';
import { Topbar } from '../components/Topbar';
import { toast } from '../components/Toast';
import { useApp, errMessage } from '../context/AppContext';
import { api, isMockMode } from '../lib/supabase';
import { mockDb } from '../lib/mock/store';

export function DeleteAccountPage() {
  const { user, logout, isMock } = useApp();
  const nav = useNavigate();
  const [confirmText, setConfirmText] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);

  if (!user) {
    return (
      <>
        <Topbar title="ลบบัญชี" back="/me/settings" showCoin={false} />
        <div className="pad form-narrow">
          <div className="card center">
            <p className="mb-3">กรุณาเข้าสู่ระบบก่อน</p>
            <Link to="/auth/login?next=/me/settings/delete" className="btn btn-primary btn-block">เข้าสู่ระบบ</Link>
          </div>
        </div>
      </>
    );
  }

  async function onDelete(e: React.FormEvent) {
    e.preventDefault();
    if (confirmText.trim() !== 'DELETE') {
      toast.error('พิมพ์ DELETE ให้ตรงทุกตัวอักษร');
      return;
    }
    setBusy(true);
    try {
      if (isMockMode) {
        mockDb.deleteAccount(password);
      } else if (api.closeAccount) {
        await api.closeAccount(password);
      } else {
        throw new Error('ไม่รองรับ');
      }
      await logout();
      toast.ok('ปิดบัญชีแล้ว');
      nav('/auth/login');
    } catch (err) {
      if (err instanceof Error && err.message === 'INVALID_PASSWORD') {
        toast.error('รหัสผ่านไม่ถูกต้อง');
      } else {
        toast.error(errMessage(err) || 'ลบไม่สำเร็จ');
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Topbar title="ลบบัญชี" back="/me/settings" showCoin={false} />
      {isMock && (
        <div className="pad" style={{ paddingBottom: 0 }}>
          <MockBanner>ตัวอย่าง flow · ทำเครื่องหมายลบบัญชีใน localStorage</MockBanner>
        </div>
      )}
      <div className="pad">
        <h2 style={{ fontSize: 20, marginBottom: 8 }}>ยืนยันการลบบัญชี</h2>
        <p style={{ fontSize: 14, color: 'var(--text-muted)', lineHeight: 1.6 }}>
          การดำเนินการนี้ปิดบัญชี Stock Comic ของคุณ — เข้าสู่ระบบด้วยอีเมลนี้ไม่ได้หลังยืนยัน
        </p>
        <div
          style={{
            margin: '12px 0 16px',
            padding: 14,
            borderRadius: 14,
            background: 'var(--danger-bg)',
            border: '1px solid #F0C8D0',
            fontSize: 13,
            lineHeight: 1.65,
            color: 'var(--danger)',
          }}
        >
          <strong>สิ่งที่จะเกิดหลังยืนยัน</strong>
          <ul style={{ paddingLeft: 18, margin: '8px 0 0' }}>
            <li>เข้าสู่ระบบด้วยอีเมลนี้ไม่ได้</li>
            <li>ชั้นหนังสือและประวัติการอ่านเข้าไม่ได้</li>
            <li>เหรียญคงเหลือ <u>ไม่คืนเป็นเงินสด</u> โอนไม่ได้ และจะหายไปเมื่อปิดบัญชี</li>
          </ul>
        </div>
        <form onSubmit={(e) => { void onDelete(e); }}>
          <div className="field">
            <label htmlFor="del-confirm">พิมพ์ DELETE เพื่อยืนยัน</label>
            <input
              id="del-confirm"
              required
              placeholder="DELETE"
              value={confirmText}
              onChange={(e) => setConfirmText(e.target.value)}
              autoComplete="off"
            />
          </div>
          <div className="field">
            <label htmlFor="del-pass">รหัสผ่าน</label>
            <PasswordInput
              id="del-pass"
              required
              placeholder="••••••••"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="current-password"
            />
          </div>
          <button
            type="submit"
            className="btn btn-danger btn-block"
            style={{ marginTop: 8 }}
            disabled={busy || confirmText.trim() !== 'DELETE'}
          >
            {busy ? 'กำลังลบ…' : 'ลบบัญชีถาวร'}
          </button>
          <Link to="/me/settings" className="btn btn-ghost btn-block" style={{ marginTop: 10 }}>
            ยกเลิก
          </Link>
        </form>
      </div>
    </>
  );
}
