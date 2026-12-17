import {
  createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode,
} from 'react';
import { authBootstrapAction, isProvisionalSessionUser, isTransientAuthFailure } from '../lib/authSession';
import { api, getSupabase, isMockMode } from '../lib/supabase';
import type { SessionUser } from '../lib/types';
import { ApiError } from '../lib/types';
import { isCode, toAppError } from '../lib/errors/translate';

interface AppCtx {
  user: SessionUser | null;
  /** Gold — reader spendable (alias kept as balance) */
  balance: number;
  gold: number;
  /** ส่วนของ gold ที่เป็นเหรียญฟรี (หมดอายุได้ ใช้ทิปไม่ได้) */
  freeGold: number;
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
  const [freeGold, setFreeGold] = useState(0);
  const [diamond, setDiamond] = useState(0);
  const [loading, setLoading] = useState(true);
  const balance = gold;
  const setBalance = setGold;
  const userRef = useRef<SessionUser | null>(null);
  /** Invalidates a session read that loses a race with login, logout, or a newer read. */
  const sessionGen = useRef(0);
  const provisionalRetries = useRef(0);
  const hydrateRef = useRef<() => Promise<void>>(async () => {});

  const commitUser = useCallback((next: SessionUser | null) => {
    userRef.current = next;
    setUser(next);
  }, []);

  const applyWallet = useCallback((w: { gold?: number; diamond?: number; balance?: number; free_gold?: number }) => {
    const g = w.gold ?? w.balance ?? 0;
    setGold(g);
    setFreeGold(Math.min(w.free_gold ?? 0, g));
    setDiamond(w.diamond ?? 0);
  }, []);

  const clearWallet = useCallback(() => {
    setGold(0);
    setFreeGold(0);
    setDiamond(0);
  }, []);

  const hydrateSession = useCallback(async () => {
    const ticket = ++sessionGen.current;
    const t0 = performance.now();
    try {
      const s = await api.getSession();
      if (ticket !== sessionGen.current) return;
      commitUser(s);
      // Unblock UI as soon as session/profile is known — do not wait on wallet or device touch.
      if (ticket === sessionGen.current) setLoading(false);
      if (import.meta.env.DEV) {
        console.info('[session-bootstrap] hydrate ready', {
          ms: Math.round(performance.now() - t0),
          hasUser: Boolean(s),
        });
      }
      if (s) {
        // Wallet fetch is independent of first paint
        void (async () => {
          try {
            const w = await api.myWallet();
            if (ticket !== sessionGen.current) return;
            applyWallet(w);
          } catch {
            if (ticket !== sessionGen.current) return;
            clearWallet();
          }
        })();
        if (isProvisionalSessionUser(s) && provisionalRetries.current < 2 && ticket === sessionGen.current) {
          provisionalRetries.current += 1;
          globalThis.setTimeout(() => {
            if (ticket !== sessionGen.current) return;
            void hydrateRef.current().catch(() => undefined);
          }, 800);
        } else if (!isProvisionalSessionUser(s)) {
          provisionalRetries.current = 0;
        }
      } else {
        clearWallet();
        provisionalRetries.current = 0;
      }
    } catch (e) {
      if (ticket !== sessionGen.current) return;
      // A blip while refreshing the access token must not wipe a stored session.
      if (!isTransientAuthFailure(e)) {
        commitUser(null);
        clearWallet();
      }
      if (ticket === sessionGen.current) setLoading(false);
      throw e;
    }
  }, [applyWallet, clearWallet, commitUser]);

  const refresh = hydrateSession;

  useEffect(() => {
    hydrateRef.current = hydrateSession;
    let cancelled = false;
    let unsubscribe = () => {};

    if (!isMockMode) {
      const client = getSupabase();
      if (client) {
        const { data: { subscription } } = client.auth.onAuthStateChange((event, session) => {
          window.setTimeout(() => {
            if (cancelled) return;
            const action = authBootstrapAction({
              event,
              sessionUserId: session?.user?.id ?? null,
              currentUserId: userRef.current?.id ?? null,
            });
            if (action === 'clear') {
              sessionGen.current += 1;
              commitUser(null);
              clearWallet();
              setLoading(false);
              return;
            }
            if (action === 'hydrate') {
              void hydrateSession().catch(() => undefined);
            }
          }, 0);
        });
        unsubscribe = () => subscription.unsubscribe();
      }
    }

    void hydrateSession().catch(() => undefined);

    return () => {
      cancelled = true;
      sessionGen.current += 1;
      unsubscribe();
    };
  }, [clearWallet, commitUser, hydrateSession]);

  /** Commit session immediately; wallet is a follow-up paint (same as hydrateSession). */
  const commitAuthUser = useCallback((u: SessionUser) => {
    const ticket = ++sessionGen.current;
    commitUser(u);
    void (async () => {
      try {
        const w = await api.myWallet();
        if (ticket !== sessionGen.current) return;
        applyWallet(w);
      } catch {
        if (ticket !== sessionGen.current) return;
        clearWallet();
      }
    })();
  }, [applyWallet, clearWallet, commitUser]);

  const login = useCallback(async (email: string, password: string) => {
    const u = await api.login(email, password);
    commitAuthUser(u);
  }, [commitAuthUser]);

  const signup = useCallback(async (
    email: string,
    password: string,
    name: string,
    birthDate?: string,
  ) => {
    const u = await api.signup(email, password, name, birthDate);
    commitAuthUser(u);
  }, [commitAuthUser]);

  const applySession = useCallback(async (u: SessionUser) => {
    commitAuthUser(u);
  }, [commitAuthUser]);

  const logout = useCallback(async () => {
    await api.logout();
    commitUser(null);
    clearWallet();
    sessionGen.current += 1;
  }, [clearWallet, commitUser]);

  const value = useMemo(
    () => ({
      user, balance, gold, freeGold, diamond, loading, isMock: isMockMode,
      refresh, login, signup, applySession, logout, setBalance, setGold, setDiamond,
    }),
    [user, balance, gold, freeGold, diamond, loading, refresh, login, signup, applySession, logout],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useApp() {
  const v = useContext(Ctx);
  if (!v) throw new Error('useApp outside provider');
  return v;
}

/** ข้อความที่แสดงผู้ใช้ (ไทย + รหัสท้าย) — แปลผ่านตัวแปลกลางทั้งหมด (สเปก error-messages §3.10-ข) */
export function errMessage(e: unknown): string {
  return toAppError(e).display;
}

/** Email attached to EMAIL_PENDING errors (message or extra.email). */
export function pendingEmailFromError(e: unknown): string | null {
  if (!(e instanceof ApiError) || !isCode(e, 'AUTH-002')) return null;
  const fromExtra = typeof e.extra?.email === 'string' ? e.extra.email : '';
  const fromMsg = e.message?.includes('@') ? e.message : '';
  return (fromExtra || fromMsg || '').trim() || null;
}
