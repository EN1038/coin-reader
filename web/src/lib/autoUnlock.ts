import { api } from './supabase';
import { ApiError, type AutoUnlockState } from './types';

/**
 * Consent text version recorded on profiles.auto_unlock_consent_version.
 * Changing the dialog copy does NOT force re-consent (product decision).
 */
export const AUTO_UNLOCK_CONSENT_VERSION = 'auto-unlock-v1';

/** Short label for the toggle: remaining Gold or ไม่จำกัด */
export function autoUnlockLimitLabel(state: AutoUnlockState): string {
  if (state.limit == null) return 'ไม่จำกัด';
  return `เหลือ ${Math.max(0, state.limit - state.spent)} Gold`;
}

export type AutoUnlockAttempt =
  | { ok: true }
  | { ok: false; gate: 'need_unlock' | 'need_coins' | 'auto_limit' | 'error'; message?: string };

/**
 * Called by reader pages for a locked, paid chapter when the reader is logged in.
 * Does nothing (gate = need_unlock) unless auto-unlock is on. Server decides and charges.
 */
export async function attemptAutoUnlock(chapter: { id: string; coin_price: number }): Promise<AutoUnlockAttempt> {
  const enabled = await api.autoUnlockState().then((s) => s.enabled).catch(() => false);
  if (!enabled) return { ok: false, gate: 'need_unlock' };
  try {
    await api.autoUnlockChapter({ chapter_id: chapter.id, expected_price: chapter.coin_price });
    return { ok: true };
  } catch (err) {
    const code = err instanceof ApiError ? err.code : '';
    if (code === 'INSUFFICIENT_COINS') {
      return {
        ok: false,
        gate: 'need_coins',
        message: `ตอนนี้ต้องใช้ ${chapter.coin_price} Gold แต่ยอด Gold ไม่พอ — เติม Gold แล้วกลับมาอ่านต่อได้ ปลดล็อกอัตโนมัติยังเปิดอยู่`,
      };
    }
    if (code === 'AUTO_LIMIT_REACHED') {
      return {
        ok: false,
        gate: 'auto_limit',
        message: 'ถึงวงเงินปลดล็อกอัตโนมัติที่ตั้งไว้แล้ว ระบบหยุดหักให้ชั่วคราว — ปิดแล้วเปิดใหม่เพื่อตั้งวงเงินใหม่',
      };
    }
    if (code === 'PRICE_CHANGED') {
      return {
        ok: false,
        gate: 'need_unlock',
        message: 'ราคาตอนเปลี่ยนแล้ว ระบบจะไม่หักราคาใหม่อัตโนมัติ — กลับไปหน้าเรื่องเพื่อปลดล็อกเอง',
      };
    }
    if (code === 'AUTO_UNLOCK_OFF') return { ok: false, gate: 'need_unlock' };
    return {
      ok: false,
      gate: 'error',
      message: err instanceof Error ? err.message : 'ปลดล็อกอัตโนมัติไม่สำเร็จ',
    };
  }
}
