/**
 * บัญชีที่สมัครด้วย LINE จะได้อีเมลสำรองที่ส่งถึงใครไม่ได้ (โดเมน .invalid ตาม RFC 2606)
 * จนกว่าผู้ใช้จะผูกอีเมลจริง — ต้องตรงกับ public.is_placeholder_email ในฐานข้อมูล
 */
export const PLACEHOLDER_EMAIL_DOMAIN = 'line.invalid';

export function isPlaceholderEmail(email: string | null | undefined): boolean {
  return (email ?? '').trim().toLowerCase().endsWith(`@${PLACEHOLDER_EMAIL_DOMAIN}`);
}

export function hasRealEmail(email: string | null | undefined): boolean {
  const e = (email ?? '').trim();
  return e.length > 0 && !isPlaceholderEmail(e);
}
