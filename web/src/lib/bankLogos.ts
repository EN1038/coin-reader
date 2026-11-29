/** Local bank logos under /public/banks (downloaded for offline use). */
export const BANK_LOGO_SRC: Record<string, string> = {
  กสิกรไทย: '/banks/kasikorn.png',
  กรุงไทย: '/banks/krungthai.png',
  ไทยพาณิชย์: '/banks/scb.png',
  กรุงเทพ: '/banks/bangkok.png',
  กรุงศรีอยุธยา: '/banks/krungsri.png',
  ทหารไทยธนชาต: '/banks/ttb.png',
  ออมสิน: '/banks/gsb.png',
  'ธ.ก.ส.': '/banks/baac.png',
};

export function bankLogoSrc(bankName: string): string | null {
  return BANK_LOGO_SRC[bankName] ?? null;
}
