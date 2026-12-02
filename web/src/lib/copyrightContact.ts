import { CONTACT_EMAIL } from './brand.ts';

/**
 * Designated copyright agent — Copyright Act (No. 5) B.E. 2565 s.43/4(3).
 *
 * BEFORE PRODUCTION Kamalat must replace remaining placeholders (name / address / phone):
 * Admin → นโยบาย / Legal → "ผู้รับแจ้งละเมิดลิขสิทธิ์ (ม.43/4(3))"
 * then Save. The public page is /legal/takedown.
 * The same four fields are also repeated inside the Terms of Service contact line.
 */
export type CopyrightContact = {
  agent_name: string;
  address: string;
  phone: string;
  email: string;
  updated_at?: string;
};

export const COPYRIGHT_CONTACT_PLACEHOLDER: CopyrightContact = {
  agent_name: '[กรอกก่อนเปิดตัว] ชื่อผู้ให้บริการ / ผู้รับมอบหมาย',
  address: '[กรอกก่อนเปิดตัว] ที่อยู่สำหรับรับหนังสือแจ้งละเมิดลิขสิทธิ์',
  phone: '[กรอกก่อนเปิดตัว] 0x-xxx-xxxx',
  email: CONTACT_EMAIL,
};

export function copyrightContactIsPlaceholder(contact: CopyrightContact): boolean {
  const blob = [contact.agent_name, contact.address, contact.phone, contact.email].join('\n');
  return blob.includes('[กรอกก่อนเปิดตัว]') || /@example\.com\b/i.test(blob);
}
