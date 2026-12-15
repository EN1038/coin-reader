import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { useNavigate } from 'react-router-dom';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { toast } from '../components/Toast';
import {
  ADULT_CHANGED_EVENT,
  getShowAdultCatalog,
  setShowAdultCatalog,
} from '../lib/adultCatalog';
import { api } from '../lib/supabase';
import { useApp } from './AppContext';
import { notifyError } from '../lib/errors';

type AdultCatalogCtx = {
  /** User opted in to see 18+ catalog this browser */
  showAdult: boolean;
  /** Bumps when preference changes — use in data-load effect deps */
  revision: number;
  requestEnable: () => void;
  disable: () => void;
};

const Ctx = createContext<AdultCatalogCtx | null>(null);

export function AdultCatalogProvider({ children }: { children: ReactNode }) {
  const { user, refresh } = useApp();
  const nav = useNavigate();
  const [showAdult, setShowAdult] = useState(() => getShowAdultCatalog());
  const [revision, setRevision] = useState(0);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [loginPromptOpen, setLoginPromptOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const onChange = () => {
      setShowAdult(getShowAdultCatalog());
      setRevision((n) => n + 1);
    };
    window.addEventListener(ADULT_CHANGED_EVENT, onChange);
    return () => window.removeEventListener(ADULT_CHANGED_EVENT, onChange);
  }, []);

  // Deep link /?adult=1 or post-login pending from toggle / banner
  useEffect(() => {
    let fromUrl = false;
    const sp = new URLSearchParams(window.location.search);
    if (sp.get('adult') === '1') {
      fromUrl = true;
      sp.delete('adult');
      const cleaned = `${window.location.pathname}${sp.toString() ? `?${sp}` : ''}${window.location.hash}`;
      window.history.replaceState(null, '', cleaned || '/');
    }

    if (getShowAdultCatalog()) return;

    if (!user) {
      if (fromUrl) setLoginPromptOpen(true);
      return;
    }

    let pending = fromUrl;
    try {
      if (sessionStorage.getItem('sc_adult_pending') === '1') {
        pending = true;
        sessionStorage.removeItem('sc_adult_pending');
      }
    } catch {
      /* ignore */
    }
    if (pending) setConfirmOpen(true);
  }, [user]);

  const bump = useCallback((on: boolean) => {
    setShowAdultCatalog(on);
    setShowAdult(on);
    setRevision((n) => n + 1);
  }, []);

  const requestEnable = useCallback(() => {
    if (getShowAdultCatalog()) return;
    if (!user) {
      setLoginPromptOpen(true);
      return;
    }
    setConfirmOpen(true);
  }, [user]);

  const disable = useCallback(() => {
    bump(false);
    toast.info('ปิดการแสดงโซน 18+ แล้ว');
  }, [bump]);

  const onConfirmAge = useCallback(async () => {
    if (!user) {
      setConfirmOpen(false);
      setLoginPromptOpen(true);
      return;
    }
    setBusy(true);
    try {
      if (!user.is_adult && api.confirmAdult) {
        await api.confirmAdult();
        await refresh();
      }
      bump(true);
      setConfirmOpen(false);
      toast.ok('เปิดโซน 18+ แล้ว');
    } catch (e) {
      notifyError(e);
    } finally {
      setBusy(false);
    }
  }, [user, bump, refresh]);

  const value = useMemo(
    () => ({ showAdult, revision, requestEnable, disable }),
    [showAdult, revision, requestEnable, disable],
  );

  return (
    <Ctx.Provider value={value}>
      {children}
      <ConfirmDialog
        open={loginPromptOpen}
        title="เข้าสู่ระบบเพื่อเปิดโซน 18+"
        description="โซน 18+ แสดงเนื้อหาสำหรับผู้ใหญ่ การเปิดใช้งานต้องเข้าสู่ระบบและยืนยันว่ามีอายุครบ 18 ปีบริบูรณ์"
        confirmLabel="ไปหน้าเข้าสู่ระบบ"
        cancelLabel="ยกเลิก"
        onCancel={() => setLoginPromptOpen(false)}
        onConfirm={() => {
          setLoginPromptOpen(false);
          try {
            sessionStorage.setItem('sc_adult_pending', '1');
          } catch {
            /* ignore */
          }
          const next = `${window.location.pathname}${window.location.search || ''}`;
          nav(`/auth/login?next=${encodeURIComponent(next.startsWith('/') ? next : '/')}`);
        }}
      />
      <ConfirmDialog
        open={confirmOpen}
        title="ยืนยันอายุ 18 ปีขึ้นไป"
        description="เนื้อหาโซน 18+ อาจมีภาพและข้อความสำหรับผู้ใหญ่เท่านั้น โดยการกดยืนยัน คุณรับรองว่ามีอายุครบ 18 ปีบริบูรณ์ และยินยอมให้แสดงเนื้อหาเรท 18+ ในบัญชีนี้"
        confirmLabel="ฉันอายุ 18+ · เปิดโซน"
        cancelLabel="ยกเลิก"
        busy={busy}
        onCancel={() => {
          if (!busy) setConfirmOpen(false);
        }}
        onConfirm={() => {
          void onConfirmAge();
        }}
      />
    </Ctx.Provider>
  );
}

export function useAdultCatalog(): AdultCatalogCtx {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error('useAdultCatalog requires AdultCatalogProvider');
  return ctx;
}
