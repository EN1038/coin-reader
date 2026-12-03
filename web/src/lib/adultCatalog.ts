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
