import { LEGAL_ENTITY_NAME } from './brand';
import type { ErrorCode } from './errors/codes';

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
 * Bank: floor comes from platform_settings.minimum_payout and writer tier payout_min
 * (admin-editable) — this is only a fallback UI hint.
 * Crypto (USDT): fixed floor 3,000 D, enforced in request_payout (DB) as well.
 */
export const PAYOUT_BANK_MIN = 200;
export const PAYOUT_CRYPTO_MIN = 3000;

/** ข้อตกลงสั้น ๆ ก่อนบันทึกช่องทางถอน */
export const PAYOUT_TERMS_TEXT =
  'ข้าพเจ้ายืนยันว่าข้อมูลบัญชี/วอลเล็ตถูกต้อง เป็นของข้าพเจ้า '
  + `และยอมรับว่า ${LEGAL_ENTITY_NAME} จะโอนตามช่องทางที่ระบุ `
  + 'และยินยอมให้ใช้สำเนาบัตรประชาชนและสำเนาสมุดบัญชี (ที่ข้าพเจ้าเซ็นรับรองสำเนา) เพื่อยืนยันตัวตนกับ Stock Comic เท่านั้น ไม่เผยแพร่สาธารณะ';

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

/** คืนรหัสข้อผิดพลาดจาก catalog (ใช้ notifyCode) หรือ null ถ้าผ่าน */
export function validateLightApply(input: ApplyAuthorInput): ErrorCode | null {
  if (!input.display_name.trim()) return 'VAL-185';
  if (!input.accept_terms) return 'VAL-186';
  const code = (input.marketing_code || '').trim();
  if (!code) return 'VAL-187';
  if (code.length > 40) return 'VAL-188';
  const url = (input.portfolio_url || '').trim();
  if (!url) return 'VAL-189';
  if (url.length < 8) return 'VAL-190';
  try {
    const u = new URL(url);
    if (!/^https?:$/.test(u.protocol)) return 'VAL-016';
  } catch {
    return 'VAL-190';
  }
  return null;
}

/** ขั้นต่ำเฉพาะช่องทาง: คริปโต 3,000 D · บัญชีธนาคารใช้ค่าจากแพลตฟอร์ม/ระดับ Creator */
export function payoutMinForMethod(method: PayoutMethod): number {
  return method === 'crypto' ? PAYOUT_CRYPTO_MIN : 0;
}

/** คืนรหัสข้อผิดพลาดจาก catalog (ใช้ notifyCode) หรือ null ถ้าผ่าน */
export function validatePayoutProfile(input: WriterPayoutProfileInput): ErrorCode | null {
  if (!input.accept_terms) return 'PAY-208';
  if (input.method !== 'bank' && input.method !== 'crypto') return 'VAL-191';
  const name = input.account_name.trim();
  if (name.length < 2) return 'VAL-192';

  if (input.method === 'bank') {
    if (input.currency !== 'THB') return 'VAL-193';
    if (!input.bank_name.trim()) return 'VAL-194';
    const acct = digitsOnly(input.bank_account_number);
    if (acct.length < 8 || acct.length > 15) return 'VAL-195';
    return null;
  }

  if (input.currency !== 'USDT') return 'VAL-196';
  if (!CRYPTO_NETWORKS.includes(input.crypto_network as CryptoNetwork)) return 'VAL-197';
  const addr = input.crypto_address.trim();
  if (addr.length < 10) return 'VAL-198';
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
