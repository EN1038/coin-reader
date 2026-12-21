import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  DEFAULT_THEME_PALETTE,
  isThemePaletteId,
  type ThemePaletteId,
} from '../lib/themePalettes';
import { syncThemeColor } from '../lib/themeColor';

export type ThemeMode = 'light' | 'dark';

const THEME_STORAGE_KEY = 'stock-manga-theme';
const PALETTE_STORAGE_KEY = 'stock-manga-palette';
/** Ignore repeat toggles from ghost clicks / double-tap after icon swap. */
const TOGGLE_LOCK_MS = 400;

type ThemeCtx = {
  theme: ThemeMode;
  palette: ThemePaletteId;
  setTheme: (t: ThemeMode) => void;
  setPalette: (p: ThemePaletteId) => void;
  toggleTheme: () => void;
};

const ThemeContext = createContext<ThemeCtx | null>(null);

export function readStoredTheme(): ThemeMode {
  try {
    const v = localStorage.getItem(THEME_STORAGE_KEY);
    if (v === 'light' || v === 'dark') return v;
  } catch { /* ignore */ }
  return 'light';
}

export function readStoredPalette(): ThemePaletteId {
  try {
    const v = localStorage.getItem(PALETTE_STORAGE_KEY);
    if (isThemePaletteId(v)) return v;
  } catch { /* ignore */ }
  return DEFAULT_THEME_PALETTE;
}

export function applyTheme(theme: ThemeMode, palette: ThemePaletteId = readStoredPalette()) {
  document.documentElement.setAttribute('data-theme', theme);
  document.documentElement.setAttribute('data-palette', palette);
  syncThemeColor(theme, palette);
  try {
    localStorage.setItem(THEME_STORAGE_KEY, theme);
    localStorage.setItem(PALETTE_STORAGE_KEY, palette);
  } catch { /* ignore */ }
}

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [theme, setThemeState] = useState<ThemeMode>(() =>
    typeof document !== 'undefined' ? readStoredTheme() : 'light',
  );
  const [palette, setPaletteState] = useState<ThemePaletteId>(() =>
    typeof document !== 'undefined' ? readStoredPalette() : DEFAULT_THEME_PALETTE,
  );
  const themeRef = useRef(theme);
  const paletteRef = useRef(palette);
  const toggleLockUntil = useRef(0);
  themeRef.current = theme;
  paletteRef.current = palette;

  useEffect(() => {
    applyTheme(theme, palette);
  }, [theme, palette]);

  const setTheme = useCallback((t: ThemeMode) => {
    if (t !== 'light' && t !== 'dark') return;
    if (t === themeRef.current) return;
    themeRef.current = t;
    applyTheme(t, paletteRef.current);
    setThemeState(t);
  }, []);

  const setPalette = useCallback((p: ThemePaletteId) => {
    if (!isThemePaletteId(p)) return;
    if (p === paletteRef.current) return;
    paletteRef.current = p;
    applyTheme(themeRef.current, p);
    setPaletteState(p);
  }, []);

  const toggleTheme = useCallback(() => {
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (now < toggleLockUntil.current) return;
    toggleLockUntil.current = now + TOGGLE_LOCK_MS;

    const next: ThemeMode = themeRef.current === 'light' ? 'dark' : 'light';
    themeRef.current = next;
    applyTheme(next, paletteRef.current);
    setThemeState(next);
  }, []);

  const value = useMemo(
    () => ({ theme, palette, setTheme, setPalette, toggleTheme }),
    [theme, palette, setTheme, setPalette, toggleTheme],
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme() {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error('useTheme must be used within ThemeProvider');
  return ctx;
}
