import { LEGAL_ENTITY_NAME } from './brand';

export const THAI_BANKS = [
  'กสิกรไทย',
  'กรุงไทย',
  'ไทยพาณิชย์',
  'กรุงเทพ',
  'กรุงศรีอยุธยา',
  'ทหารไทยธนชาต',
  'ออมสิน',
  'ธ.ก.ส.',
  'อื่น ๆ',
] as const;

export const CRYPTO_NETWORKS = ['TRX', 'Polygon', 'Ethereum'] as const;

export const WRITER_CONTRACT_VERSION = 'writer-tos-v1';

/**
 * Fallback UI hint only — real floor comes from platform_settings.minimum_payout
 * and writer tier payout_min (admin-editable). Method no longer forces 200.
 */
export const PAYOUT_BANK_MIN = 200;
export const PAYOUT_CRYPTO_MIN = 200;

/** ข้อตกลงสั้น ๆ ก่อนบันทึกช่องทางถอน */
export const PAYOUT_TERMS_TEXT =
  'ข้าพเจ้ายืนยันว่าข้อมูลบัญชี/วอลเล็ตถูกต้อง เป็นของข้าพเจ้า '
  + `และยอมรับว่า ${LEGAL_ENTITY_NAME} จะโอนตามช่องทางที่ระบุ โดยไม่เก็บเอกสารบัตรประชาชนเพิ่ม `
  + 'การยืนยันตัวตนอ้างอิงจากลิงก์โซเชียลที่ผูกโปรไฟล์ไว้แล้วตามข้อตกลง Creator';

export interface ApplyAuthorInput {
  display_name: string;
  /** Social profile URL (Facebook / X / etc.) that links back to Stock Comic profile */
  portfolio_url: string;
  /**
   * รหัสแนะนำจากทีมขาย (กำหนดระดับเริ่มต้น + จำนวนเดือนล็อก)
   * หากไม่มีให้ใส่ 000
   */
  marketing_code: string;
  accept_terms: boolean;
  /** @deprecated kept optional for older clients */
  bio?: string;
  content_types?: string[];
  preferred_genres?: string[];
}

export type PayoutMethod = 'bank' | 'crypto';
export type PayoutCurrency = 'THB' | 'USDT';
export type CryptoNetwork = (typeof CRYPTO_NETWORKS)[number];

export interface WriterPayoutProfileInput {
  method: PayoutMethod;
  currency: PayoutCurrency;
  /** ธนาคาร (bank) */
  bank_name: string;
  /** ชื่อบัญชี / ชื่อวอลเล็ต */
  account_name: string;
  /** เลขบัญชี (bank) */
  bank_account_number: string;
  /** Network (crypto) */
  crypto_network: CryptoNetwork | '';
  /** Wallet address (crypto) */
  crypto_address: string;
  accept_terms: boolean;
}

export interface WriterPayoutProfile {
  method: PayoutMethod;
  currency: PayoutCurrency;
  bank_name?: string | null;
  account_name: string;
  /** alias kept for older UI */
  bank_account_name?: string;
  bank_account_number?: string | null;
  crypto_network?: string | null;
  crypto_address?: string | null;
  terms_accepted_at?: string;
  updated_at?: string;
}

export function digitsOnly(value: string): string {
  return value.replace(/\D/g, '');
}

export function validateLightApply(input: ApplyAuthorInput): string | null {
  if (!input.display_name.trim()) return 'กรุณาระบุนามปากกา';
  if (!input.accept_terms) return 'กรุณายอมรับข้อกำหนด Creator';
  const code = (input.marketing_code || '').trim();
  if (!code) return 'กรุณาระบุรหัสแนะนำ (หากไม่มีใส่ 000)';
  if (code.length > 40) return 'รหัสแนะนำยาวเกินไป';
  const url = (input.portfolio_url || '').trim();
  if (!url) return 'กรุณาระบุลิงก์โซเชียล (Facebook / X ฯลฯ)';
  if (url.length < 8) return 'ลิงก์โซเชียลไม่ถูกต้อง';
  try {
    const u = new URL(url);
    if (!/^https?:$/.test(u.protocol)) return 'ลิงก์ต้องขึ้นต้นด้วย http หรือ https';
  } catch {
    return 'ลิงก์โซเชียลไม่ถูกต้อง';
  }
  return null;
}

/** Method-specific floor retired — use platform/tier settings. */
export function payoutMinForMethod(_method: PayoutMethod): number {
  return 0;
}

export function validatePayoutProfile(input: WriterPayoutProfileInput): string | null {
  if (!input.accept_terms) return 'กรุณายอมรับข้อตกลงและเงื่อนไขก่อนบันทึก';
  if (input.method !== 'bank' && input.method !== 'crypto') return 'เลือกวิธีถอนเงิน';
  const name = input.account_name.trim();
  if (name.length < 2) return 'กรุณาระบุชื่อบัญชี';

  if (input.method === 'bank') {
    if (input.currency !== 'THB') return 'สกุลเงินธนาคารรองรับเฉพาะบาท (THB)';
    if (!input.bank_name.trim()) return 'เลือกธนาคาร';
    const acct = digitsOnly(input.bank_account_number);
    if (acct.length < 8 || acct.length > 15) return 'เลขบัญชีต้อง 8–15 หลัก';
    return null;
  }

  if (input.currency !== 'USDT') return 'คริปโตรองรับเฉพาะ USDT';
  if (!CRYPTO_NETWORKS.includes(input.crypto_network as CryptoNetwork)) {
    return 'เลือก Network (TRX / Polygon / Ethereum)';
  }
  const addr = input.crypto_address.trim();
  if (addr.length < 10) return 'กรุณาระบุ Address ให้ครบ';
  return null;
}

export function emptyPayoutProfile(): WriterPayoutProfileInput {
  return {
    method: 'bank',
    currency: 'THB',
    bank_name: THAI_BANKS[0],
    account_name: '',
    bank_account_number: '',
    crypto_network: 'TRX',
    crypto_address: '',
    accept_terms: false,
  };
}
