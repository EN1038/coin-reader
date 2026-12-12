/**
 * Creator pen name rules (mirrors the authors pen-name trigger in the DB).
 * Invalid input is reported with WRT-015, whose message states these rules.
 */
export const PEN_NAME_MAX = 80;

const EMAIL_LIKE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

/** Trim and collapse inner whitespace. */
export function normalizePenName(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

/** A pen name is public: never let an e-mail address become one. */
export function isEmailLike(value: string): boolean {
  return EMAIL_LIKE.test(value.trim());
}

/** 1–80 characters after normalising, and not an e-mail address. */
export function isValidPenName(value: string): boolean {
  const name = normalizePenName(value);
  const length = Array.from(name).length;
  return length >= 1 && length <= PEN_NAME_MAX && !isEmailLike(name);
}
