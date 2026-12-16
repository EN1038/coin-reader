/** Preference: show 18+ catalog (separate from profiles.is_adult attestation). */
const KEY = 'sc_show_adult_catalog';
export const ADULT_CHANGED_EVENT = 'sc-adult-catalog-changed';

export function getShowAdultCatalog(): boolean {
  try {
    return localStorage.getItem(KEY) === '1';
  } catch {
    return false;
  }
}

export function setShowAdultCatalog(on: boolean): void {
  try {
    localStorage.setItem(KEY, on ? '1' : '0');
  } catch {
    /* ignore quota / private mode */
  }
  window.dispatchEvent(new CustomEvent(ADULT_CHANGED_EVENT, { detail: { on } }));
}

export function workIsAdult(rating: string | null | undefined): boolean {
  return String(rating ?? '') === '18+';
}

/** Category/label that should use the adult (danger) accent — e.g. "Adult ผู้ใหญ่ 18+". */
export function categoryLooksAdult(name: string | null | undefined): boolean {
  const s = String(name ?? '').trim().toLowerCase();
  if (!s) return false;
  return (
    s.includes('18+')
    || s.includes('adult')
    || s.includes('ผู้ใหญ่')
    || s === '18'
  );
}
