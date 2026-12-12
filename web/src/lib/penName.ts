/** Creator pen name rules (mirrors author_set_profile / authors trigger in the DB). */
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

/** Thai message for an invalid pen name, or null when it is fine. */
export function penNameProblem(value: string): string | null {
  const name = normalizePenName(value);
  if (!name) return 'กรุณากรอกนามปากกา';
  if (Array.from(name).length > PEN_NAME_MAX) return `นามปากกายาวได้ไม่เกิน ${PEN_NAME_MAX} ตัวอักษร`;
  if (isEmailLike(name)) return 'ห้ามใช้อีเมลเป็นนามปากกา เพราะนามปากกาจะแสดงต่อสาธารณะ';
  return null;
}
