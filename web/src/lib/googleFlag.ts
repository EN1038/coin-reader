import { api } from './supabase';

/**
 * ปุ่ม Google แสดงเมื่อ:
 * 1) ตั้ง VITE_GOOGLE_LOGIN=true ตอน build (หลังเปิด Google provider ใน Supabase แล้ว)
 * 2) โหมดใช้งานจริงมี googleLoginStart (mock ไม่มี)
 */
export function isGoogleLoginEnabled(): boolean {
  return import.meta.env.VITE_GOOGLE_LOGIN === 'true' && Boolean(api.googleLoginStart);
}
