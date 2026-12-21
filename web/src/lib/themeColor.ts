import type { ThemePaletteId } from './themePalettes';

const LIGHT_BG: Record<ThemePaletteId, string> = {
  sapphire: '#F5F9FF',
  rose: '#FFF7F9',
  emerald: '#F3FAF6',
  amber: '#FFF9F0',
};

export function themeColorFor(theme: 'light' | 'dark', palette: ThemePaletteId): string {
  if (theme === 'dark') return '#000000';
  return LIGHT_BG[palette] ?? LIGHT_BG.sapphire;
}

/** Keep the mobile status bar and system navigation the same color as the page background. */
export function syncThemeColor(theme: 'light' | 'dark', palette: ThemePaletteId) {
  if (typeof document === 'undefined') return;
  const meta = document.querySelector('meta[name="theme-color"]');
  if (!meta) return;
  const computed = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim();
  meta.setAttribute('content', computed || themeColorFor(theme, palette));
}
