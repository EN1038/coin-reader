import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Topbar } from '../components/Topbar';
import { MockBanner } from '../components/MockBanner';
import { PasswordInput } from '../components/PasswordInput';
import { IconClock, IconDevices, IconLogOut, IconPhone } from '../components/icons';
import { toast } from '../components/Toast';
import { useApp } from '../context/AppContext';
import { api } from '../lib/supabase';
import { MAX_USER_DEVICES } from '../lib/device';
import { relativeTime } from '../lib/format';
import { evaluatePassword } from '../lib/passwordStrength';
import type { UserDevice } from '../lib/types';
import { notifyError, notifyCode } from '../lib/errors';

type ResetStatus = { can_reset: boolean; reset_available_at: string | null };

/** วันที่รูปแบบไทย (เขตเวลาไทย) สำหรับวันที่รีเซ็ตครั้งถัดไป */
function formatResetDate(iso: string): string {
  return new Date(iso).toLocaleDateString('th-TH', {
    timeZone: 'Asia/Bangkok',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

export function DevicesPage() {
  const { user, isMock } = useApp();
  const [rows, setRows] = useState<UserDevice[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [resetStatus, setResetStatus] = useState<ResetStatus | null>(null);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [pwBusy, setPwBusy] = useState(false);

  const strength = evaluatePassword(newPassword);
  const mismatch = confirmPassword.length > 0 && confirmPassword !== newPassword;

  const loadResetStatus = useCallback(async () => {
    if (!user || !api.deviceResetStatus) {
      setResetStatus(null);
      return;
    }
    try {
      setResetStatus(await api.deviceResetStatus());
    } catch (e) {
      notifyError(e);
      setResetStatus(null);
    }
  }, [user]);

  const load = useCallback(async () => {
    if (!user || !api.listDevices) {
      setRows([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      setRows(await api.listDevices());
    } catch (e) {
      notifyError(e);
      setRows([]);
    } finally {
      setLoading(false);
    }
    void loadResetStatus();
  }, [user, loadResetStatus]);

  useEffect(() => {
    void load();
  }, [load]);

  if (!user) {
    return (
      <>
        <Topbar title="ความปลอดภัย" back="/me/settings" showCoin={false} />
        <div className="pad form-narrow">
          <div className="card center">
            <p className="mb-3">กรุณาเข้าสู่ระบบก่อนจัดการความปลอดภัย</p>
            <Link to="/auth/login?next=/me/settings/devices" className="btn btn-primary btn-block">
              เข้าสู่ระบบ
            </Link>
          </div>
        </div>
      </>
    );
  }

  async function onChangePassword(e: React.FormEvent) {
    e.preventDefault();
    if (!api.updatePassword) {
      notifyCode('SYS-015');
      return;
    }
    if (!currentPassword.trim()) {
      notifyCode('VAL-104');
      return;
    }
    if (!strength.acceptable) {
      notifyCode('VAL-007');
      return;
    }
    if (newPassword !== confirmPassword) {
      notifyCode('VAL-006');
      return;
    }
    if (newPassword === currentPassword) {
      notifyCode('VAL-105');
      return;
    }
    setPwBusy(true);
    try {
      await api.updatePassword(newPassword, currentPassword);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      toast.ok('เปลี่ยนรหัสผ่านแล้ว');
    } catch (err) {
      notifyError(err);
    } finally {
      setPwBusy(false);
    }
  }

  // รีเซ็ต: ออกจากทุกเครื่องอื่น — ทำได้เฉพาะจากเครื่องในรายการ และ 1 ครั้งต่อ 90 วัน (ไม่มีการลบทีละเครื่อง)
  async function resetOtherDevices() {
    if (!api.revokeOtherDevices) return;
    const others = rows.filter((d) => !d.is_current).length;
    if (others < 1) {
      toast.info('ไม่มีอุปกรณ์อื่นที่ต้องออก');
      return;
    }
    if (!window.confirm(`รีเซ็ตทุกอุปกรณ์ (ออกจากระบบ ${others} เครื่องอื่น)?\n\nรีเซ็ตได้ 1 ครั้งทุก 90 วัน`)) return;
    setBusy(true);
    try {
      const r = await api.revokeOtherDevices();
      toast.ok(`รีเซ็ตทุกอุปกรณ์แล้ว ออกจากระบบ ${r.revoked_count} เครื่อง`);
      await load();
    } catch (e) {
      notifyError(e);
      await loadResetStatus();
    } finally {
      setBusy(false);
    }
  }

  const canReset = resetStatus?.can_reset === true;
  const resetDate = resetStatus?.reset_available_at ? formatResetDate(resetStatus.reset_available_at) : null;

  return (
    <>
      <Topbar title="ความปลอดภัย" back="/me/settings" showCoin={false} />
      {isMock && (
        <div className="pad" style={{ paddingBottom: 0 }}>
          <MockBanner>จำกัดสูงสุด {MAX_USER_DEVICES} อุปกรณ์ต่อบัญชี (mock)</MockBanner>
        </div>
      )}

      <section className="security-section">
        <div className="security-section-head">
          <h2>รหัสผ่าน</h2>
          <p>เปลี่ยนจากหน้านี้ต้องยืนยันรหัสผ่านปัจจุบัน หากจำรหัสเดิมไม่ได้ ให้ใช้ลิงก์รีเซ็ตทางอีเมลด้านล่างแทน</p>
        </div>
        <form className="security-password-card" onSubmit={(e) => { void onChangePassword(e); }}>
          <div className="field">
            <label htmlFor="sec-current-pass">รหัสผ่านปัจจุบัน</label>
            <PasswordInput
              id="sec-current-pass"
              required
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              placeholder="รหัสผ่านที่ใช้เข้าสู่ระบบอยู่"
              autoComplete="current-password"
            />
          </div>
          <div className="field">
            <label htmlFor="sec-new-pass">รหัสผ่านใหม่</label>
            <PasswordInput
              id="sec-new-pass"
              required
              minLength={8}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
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
            <label htmlFor="sec-new-pass2">ยืนยันรหัสผ่านใหม่</label>
            <PasswordInput
              id="sec-new-pass2"
              required
              minLength={8}
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="พิมพ์รหัสผ่านใหม่อีกครั้ง"
              autoComplete="new-password"
              aria-invalid={mismatch || undefined}
            />
            {mismatch ? <p className="field-hint danger">รหัสผ่านไม่ตรงกัน</p> : null}
          </div>
          <button type="submit" className="btn btn-primary btn-block" disabled={pwBusy}>
            {pwBusy ? 'กำลังบันทึก…' : 'บันทึกรหัสผ่านใหม่'}
          </button>
          <p className="security-password-forgot">
            จำรหัสผ่านปัจจุบันไม่ได้?{' '}
            <Link to="/auth/forgot">ตั้งรหัสใหม่โดยไม่ต้องใช้รหัสเดิม</Link>
          </p>
        </form>
      </section>

      <section className="security-section">
        <div className="security-section-head">
          <h2>อุปกรณ์ที่เข้าสู่ระบบ</h2>
          <p>
            บัญชีนี้เข้าสู่ระบบได้สูงสุด {MAX_USER_DEVICES} เครื่อง — เครื่องที่ 6 จะเข้าสู่ระบบไม่ได้เลย
            <br />
            หากต้องการออกจากเครื่องอื่น ให้กด “รีเซ็ตทุกอุปกรณ์” จากหนึ่งในเครื่องทั้ง 5 นี้ได้เพียงครั้งเดียวทุก 90 วัน
            (ไม่สามารถลบทีละเครื่องได้)
            <br />
            หากทั้ง 5 เครื่องไม่สามารถใช้งานได้แล้ว กรุณาติดต่อแอดมินเพื่อยืนยันตัวตน
          </p>
        </div>

        <div className="devices-head">
          <p className="devices-count">
            {loading ? '…' : `${rows.length}/${MAX_USER_DEVICES}`} อุปกรณ์ที่เข้าสู่ระบบ
          </p>
          <button
            type="button"
            className="devices-logout-all"
            disabled={busy || loading || !canReset || rows.filter((d) => !d.is_current).length === 0}
            onClick={() => { void resetOtherDevices(); }}
          >
            <IconLogOut size={18} />
            <span>รีเซ็ตทุกอุปกรณ์</span>
          </button>
        </div>
        {!loading && resetStatus && !canReset && resetDate && (
          <p className="devices-count" style={{ marginTop: 8 }}>
            รีเซ็ตได้อีกครั้งตั้งแต่วันที่ {resetDate}
          </p>
        )}

        <div className="devices-list">
          {loading && <div className="devices-empty">กำลังโหลด…</div>}
          {!loading && rows.length === 0 && (
            <div className="devices-empty">ยังไม่พบบันทึกอุปกรณ์</div>
          )}
          {!loading && rows.map((d) => {
            const mobile = /android|ios|mobile/i.test(`${d.platform} ${d.label}`);
            return (
              <div key={d.id} className={`devices-card${d.is_current ? ' is-current' : ''}`}>
                <div className={`devices-ic${d.is_current ? ' on' : ''}`} aria-hidden>
                  {mobile ? <IconPhone size={22} /> : <IconDevices size={22} />}
                </div>
                <div className="devices-meta">
                  <div className="devices-title-row">
                    <span className="devices-title">{d.label}</span>
                    {d.is_current && <span className="devices-badge">อุปกรณ์นี้</span>}
                  </div>
                  <div className="devices-sub">
                    <span>{d.platform}</span>
                    <span className="devices-dot" aria-hidden />
                    <span className="devices-seen">
                      <IconClock size={14} />
                      {d.last_seen_at ? relativeTime(d.last_seen_at) : '—'}
                    </span>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </>
  );
}
