import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';

export type ThemeMode = 'light' | 'dark';

const STORAGE_KEY = 'stock-manga-theme';
/** Ignore repeat toggles from ghost clicks / double-tap after icon swap. */
const TOGGLE_LOCK_MS = 400;

type ThemeCtx = {
  theme: ThemeMode;
  setTheme: (t: ThemeMode) => void;
  toggleTheme: () => void;
};

const ThemeContext = createContext<ThemeCtx | null>(null);

export function readStoredTheme(): ThemeMode {
  try {
    const v = localStorage.getItem(STORAGE_KEY);
    if (v === 'light' || v === 'dark') return v;
  } catch { /* ignore */ }
  return 'light';
}

export function applyTheme(theme: ThemeMode) {
  document.documentElement.setAttribute('data-theme', theme);
  try { localStorage.setItem(STORAGE_KEY, theme); } catch { /* ignore */ }
}

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [theme, setThemeState] = useState<ThemeMode>(() =>
    typeof document !== 'undefined' ? readStoredTheme() : 'light',
  );
  const themeRef = useRef(theme);
  const toggleLockUntil = useRef(0);
  themeRef.current = theme;

  // Keep DOM in sync on mount / external remounts (e.g. HMR).
  useEffect(() => {
    applyTheme(theme);
  }, [theme]);

  const setTheme = useCallback((t: ThemeMode) => {
    if (t !== 'light' && t !== 'dark') return;
    if (t === themeRef.current) return;
    themeRef.current = t;
    applyTheme(t);
    setThemeState(t);
  }, []);

  const toggleTheme = useCallback(() => {
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (now < toggleLockUntil.current) return;
    toggleLockUntil.current = now + TOGGLE_LOCK_MS;

    const next: ThemeMode = themeRef.current === 'light' ? 'dark' : 'light';
    themeRef.current = next;
    applyTheme(next);
    setThemeState(next);
  }, []);

  const value = useMemo(() => ({ theme, setTheme, toggleTheme }), [theme, setTheme, toggleTheme]);

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme() {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error('useTheme must be used within ThemeProvider');
  return ctx;
}
