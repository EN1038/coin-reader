import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Topbar } from '../components/Topbar';
import { MockBanner } from '../components/MockBanner';
import { IconClock, IconDevices, IconLogOut, IconPhone } from '../components/icons';
import { toast } from '../components/Toast';
import { errMessage, useApp } from '../context/AppContext';
import { api } from '../lib/supabase';
import { MAX_USER_DEVICES } from '../lib/device';
import { relativeTime } from '../lib/format';
import type { UserDevice } from '../lib/types';

export function DevicesPage() {
  const { user, isMock } = useApp();
  const [rows, setRows] = useState<UserDevice[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);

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
      toast.error(errMessage(e));
      setRows([]);
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    void load();
  }, [load]);

  if (!user) {
    return (
      <>
        <Topbar title="อุปกรณ์ที่เข้าสู่ระบบ" back="/me/settings" showCoin={false} />
        <div className="pad form-narrow">
          <div className="card center">
            <p className="mb-3">กรุณาเข้าสู่ระบบก่อนจัดการอุปกรณ์</p>
            <Link to="/auth/login?next=/me/settings/devices" className="btn btn-primary btn-block">
              เข้าสู่ระบบ
            </Link>
          </div>
        </div>
      </>
    );
  }

  async function revokeOne(d: UserDevice) {
    if (!api.revokeDevice || d.is_current) return;
    if (!window.confirm(`ออกจากระบบบน “${d.label}” (${d.platform})?`)) return;
    setBusyId(d.id);
    try {
      await api.revokeDevice(d.id);
      toast.ok('ออกจากระบบอุปกรณ์นั้นแล้ว');
      await load();
    } catch (e) {
      toast.error(errMessage(e));
    } finally {
      setBusyId(null);
    }
  }

  async function revokeOthers() {
    if (!api.revokeOtherDevices) return;
    const others = rows.filter((d) => !d.is_current).length;
    if (others < 1) {
      toast.info('ไม่มีอุปกรณ์อื่นที่ต้องออก');
      return;
    }
    if (!window.confirm(`ออกจากระบบทุกเครื่องยกเว้นอุปกรณ์นี้ (${others} เครื่อง)?`)) return;
    setBusyId('all');
    try {
      const r = await api.revokeOtherDevices();
      toast.ok(`ออกแล้ว ${r.revoked_count} เครื่อง`);
      await load();
    } catch (e) {
      toast.error(errMessage(e));
    } finally {
      setBusyId(null);
    }
  }

  return (
    <>
      <Topbar title="อุปกรณ์ที่เข้าสู่ระบบ" back="/me/settings" showCoin={false} />
      {isMock && (
        <div className="pad" style={{ paddingBottom: 0 }}>
          <MockBanner>จำกัดสูงสุด {MAX_USER_DEVICES} อุปกรณ์ต่อบัญชี (mock)</MockBanner>
        </div>
      )}

      <div className="devices-head">
        <p className="devices-count">
          {loading ? '…' : `${rows.length}/${MAX_USER_DEVICES}`} อุปกรณ์ที่เข้าสู่ระบบ
        </p>
        <button
          type="button"
          className="devices-logout-all"
          disabled={busyId !== null || rows.filter((d) => !d.is_current).length === 0}
          onClick={() => { void revokeOthers(); }}
        >
          <IconLogOut size={18} />
          <span>ออกทั้งหมด</span>
        </button>
      </div>

      <p className="devices-hint">
        บัญชีหนึ่งเข้าสู่ระบบได้สูงสุด {MAX_USER_DEVICES} เครื่อง — ป้องกันแชร์ไอดี
      </p>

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
              {!d.is_current && (
                <button
                  type="button"
                  className="btn btn-ghost btn-sm devices-revoke"
                  disabled={busyId !== null}
                  onClick={() => { void revokeOne(d); }}
                >
                  {busyId === d.id ? '…' : 'ออก'}
                </button>
              )}
            </div>
          );
        })}
      </div>
    </>
  );
}
