export type ThemePaletteId = 'sapphire' | 'rose' | 'emerald' | 'amber';

export type ThemePaletteOption = {
  id: ThemePaletteId;
  label: string;
  /** Swatch shown in the picker (brand primary). */
  swatch: string;
  /** Soft companion for the dual-tone chip. */
  soft: string;
};

/** Curated brand palettes — not free-form color picking. */
export const THEME_PALETTES: ThemePaletteOption[] = [
  { id: 'sapphire', label: 'น้ำเงิน', swatch: '#0F52BA', soft: '#3886FF' },
  { id: 'rose', label: 'ชมพู', swatch: '#C43B6E', soft: '#E86B95' },
  { id: 'emerald', label: 'เขียว', swatch: '#0F7A5A', soft: '#2FA37C' },
  { id: 'amber', label: 'อำพัน', swatch: '#B86A00', soft: '#E09A2B' },
];

export const DEFAULT_THEME_PALETTE: ThemePaletteId = 'sapphire';

export function isThemePaletteId(v: unknown): v is ThemePaletteId {
  return THEME_PALETTES.some((p) => p.id === v);
}
