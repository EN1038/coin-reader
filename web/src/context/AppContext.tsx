import {
  createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode,
} from 'react';
import { api, isMockMode } from '../lib/supabase';
import type { SessionUser } from '../lib/types';
import { ApiError } from '../lib/types';

interface AppCtx {
  user: SessionUser | null;
  /** Gold — reader spendable (alias kept as balance) */
  balance: number;
  gold: number;
  diamond: number;
  loading: boolean;
  isMock: boolean;
  refresh: () => Promise<void>;
  login: (email: string, password: string) => Promise<void>;
  signup: (
    email: string,
    password: string,
    name: string,
    birthDate?: string,
  ) => Promise<void>;
  /** After email OTP verify — establish session in context */
  applySession: (u: SessionUser) => Promise<void>;
  logout: () => Promise<void>;
  setBalance: (n: number) => void;
  setGold: (n: number) => void;
  setDiamond: (n: number) => void;
}

const Ctx = createContext<AppCtx | null>(null);

export function AppProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<SessionUser | null>(null);
  const [gold, setGold] = useState(0);
  const [diamond, setDiamond] = useState(0);
  const [loading, setLoading] = useState(true);
  const balance = gold;
  const setBalance = setGold;

  const applyWallet = useCallback((w: { gold?: number; diamond?: number; balance?: number }) => {
    const g = w.gold ?? w.balance ?? 0;
    setGold(g);
    setDiamond(w.diamond ?? 0);
  }, []);

  const refresh = useCallback(async () => {
    const s = await api.getSession();
    setUser(s);
    if (s) {
      try {
        applyWallet(await api.myWallet());
      } catch {
        setGold(0);
        setDiamond(0);
      }
    } else {
      setGold(0);
      setDiamond(0);
    }
  }, [applyWallet]);

  useEffect(() => {
    refresh().finally(() => setLoading(false));
  }, [refresh]);

  const login = useCallback(async (email: string, password: string) => {
    const u = await api.login(email, password);
    setUser(u);
    applyWallet(await api.myWallet());
  }, [applyWallet]);

  const signup = useCallback(async (
    email: string,
    password: string,
    name: string,
    birthDate?: string,
  ) => {
    const u = await api.signup(email, password, name, birthDate);
    setUser(u);
    applyWallet(await api.myWallet());
  }, [applyWallet]);

  const applySession = useCallback(async (u: SessionUser) => {
    setUser(u);
    try {
      applyWallet(await api.myWallet());
    } catch {
      setGold(0);
      setDiamond(0);
    }
  }, [applyWallet]);

  const logout = useCallback(async () => {
    await api.logout();
    setUser(null);
    setGold(0);
    setDiamond(0);
  }, []);

  const value = useMemo(
    () => ({
      user, balance, gold, diamond, loading, isMock: isMockMode,
      refresh, login, signup, applySession, logout, setBalance, setGold, setDiamond,
    }),
    [user, balance, gold, diamond, loading, refresh, login, signup, applySession, logout],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useApp() {
  const v = useContext(Ctx);
  if (!v) throw new Error('useApp outside provider');
  return v;
}

export function errMessage(e: unknown): string {
  if (e instanceof ApiError) {
    switch (e.code) {
      case 'INSUFFICIENT_COINS': return 'Gold ไม่พอ';
      case 'PRICE_CHANGED': return 'ราคาเปลี่ยนแล้ว กรุณาลองใหม่';
      case 'UNAUTHORIZED': return e.message || 'กรุณาเข้าสู่ระบบ';
      case 'EMAIL_PENDING': return 'กรุณายืนยันอีเมลด้วยรหัส OTP';
      case 'DEVICE_LIMIT':
        return e.message || 'บัญชีนี้เข้าสู่ระบบครบ 5 อุปกรณ์แล้ว — เลือกเครื่องที่จะออกเพื่อใช้เครื่องนี้แทน';
      case 'DEVICE_REVOKED':
        return e.message || 'อุปกรณ์นี้ถูกออกจากระบบแล้ว';
      case 'ACCOUNT_SUSPENDED':
        return e.message || 'บัญชีถูกระงับชั่วคราว — ติดต่อฝ่ายสนับสนุน';
      case 'ACCOUNT_BANNED':
        return e.message || 'บัญชีถูกแบนแล้ว';
      case 'IDEMPOTENCY_CONFLICT': return 'คำขอซ้ำกับแพ็กอื่น';
      default: return e.message || e.code;
    }
  }
  if (e instanceof Error) return e.message;
  return 'เกิดข้อผิดพลาด';
}

/** Email attached to EMAIL_PENDING errors (message or extra.email). */
export function pendingEmailFromError(e: unknown): string | null {
  if (!(e instanceof ApiError) || e.code !== 'EMAIL_PENDING') return null;
  const fromExtra = typeof e.extra?.email === 'string' ? e.extra.email : '';
  const fromMsg = e.message?.includes('@') ? e.message : '';
  return (fromExtra || fromMsg || '').trim() || null;
}
