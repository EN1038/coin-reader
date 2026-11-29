import { useEffect, useState } from 'react';
import type { SessionUser, Work } from '../lib/types';
import { isCountryAllowed, needsPhoneVerify } from '../lib/access';
import { detectCountryCode } from '../lib/countries';
import { api } from '../lib/supabase';
import { errMessage } from '../context/AppContext';
import { toast } from './Toast';
import { IconGlobe, IconPhone } from './icons';

type GateKind = 'country' | 'phone' | null;

export function useWorkAccessGate(work: Work | null, user: SessionUser | null | undefined) {
  const [countryCode, setCountryCode] = useState<string | null>(null);
  const [geoReady, setGeoReady] = useState(false);

  useEffect(() => {
    let cancelled = false;
    detectCountryCode()
      .then((code) => {
        if (!cancelled) setCountryCode(code);
      })
      .finally(() => {
        if (!cancelled) setGeoReady(true);
      });
    return () => { cancelled = true; };
  }, []);

  const countryBlocked = Boolean(
    work
    && geoReady
    && !isCountryAllowed(work.country_access_mode, work.country_codes, countryCode),
  );
  const phoneNeeded = Boolean(work && needsPhoneVerify(work, user));

  const gate: GateKind = countryBlocked ? 'country' : phoneNeeded ? 'phone' : null;
  const canAccess = !gate;

  return { canAccess, gate, countryCode, geoReady };
}

export function WorkAccessGatePanel({
  kind,
  user,
  onVerified,
}: {
  kind: Exclude<GateKind, null>;
  user: SessionUser | null | undefined;
  onVerified?: (next: SessionUser) => void;
}) {
  const [phone, setPhone] = useState(user?.phone ?? '');
  const [busy, setBusy] = useState(false);

  if (kind === 'country') {
    return (
      <div className="work-access-gate" role="alert">
        <IconGlobe size={22} className="work-access-gate-ic" />
        <h2>ไม่สามารถเข้าถึงเนื้อหานี้ได้</h2>
        <p>เนื้อหานี้ถูกจำกัดตามประเทศของคุณ</p>
      </div>
    );
  }

  return (
    <div className="work-access-gate" role="dialog" aria-labelledby="phone-gate-title">
      <IconPhone size={22} className="work-access-gate-ic" />
      <h2 id="phone-gate-title">ต้องยืนยันเบอร์มือถือ</h2>
      <p>Creator กำหนดให้นักอ่านยืนยันเบอร์ก่อนเข้าอ่านเรื่องนี้</p>
      {!user ? (
        <p className="hint">กรุณาเข้าสู่ระบบก่อนยืนยันเบอร์</p>
      ) : (
        <form
          className="work-access-phone-form"
          onSubmit={(e) => {
            e.preventDefault();
            void (async () => {
              if (!api.verifyReaderPhone) {
                toast.error('ระบบยืนยันเบอร์ยังไม่พร้อม');
                return;
              }
              setBusy(true);
              try {
                const r = await api.verifyReaderPhone(phone);
                toast.ok('ยืนยันเบอร์แล้ว');
                onVerified?.({
                  ...user,
                  phone: r.phone,
                  phone_verified_at: r.phone_verified_at,
                });
              } catch (err) {
                toast.error(errMessage(err));
              } finally {
                setBusy(false);
              }
            })();
          }}
        >
          <label>
            เบอร์มือถือ
            <input
              type="tel"
              required
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="08x-xxx-xxxx"
              autoComplete="tel"
            />
          </label>
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {busy ? 'กำลังยืนยัน…' : 'ยืนยันเบอร์'}
          </button>
        </form>
      )}
    </div>
  );
}
