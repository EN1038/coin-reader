/** Reader / writer achievement tiers — mock economy (Stock Comic) */

export type ReaderTierId = 'none' | 'bronze' | 'silver' | 'gold' | 'platinum';
/** Creator tier id — seed t1–t5; admin may add more (e.g. t6) */
export type WriterTierId = string;

export interface ReaderTier {
  id: ReaderTierId;
  label: string;
  /** cumulative top-up Gold (paid only, excludes check-in etc.) */
  minLifetime: number;
  /** bonus % of the lifetime top-up when first reaching this tier */
  bonusPercent: number;
}

export interface WriterTier {
  id: WriterTierId;
  label: string;
  level: number;
  /** ยอดขายเดือนนี้ (Gold) ที่ต้องถึงเพื่อเลื่อนมาระดับนี้ */
  promoteTarget: number;
  /** ยอดขายเดือนก่อน (Gold) ที่ต้องถึงเพื่อรักษาระดับ */
  maintainNeed: number;
  /** platform fee in basis points (1500 = 15%) */
  feeBps: number;
  /** null = ไม่จำกัดจำนวนครั้งต่อเดือน */
  payoutsPerMonth: number | null;
  payoutMin: number;
  payoutMax: number;
  canPromoBanner: boolean;
}

export const READER_TIERS: ReaderTier[] = [
  { id: 'none', label: 'ทั่วไป', minLifetime: 0, bonusPercent: 0 },
  { id: 'bronze', label: 'Bronze', minLifetime: 500, bonusPercent: 1 },
  { id: 'silver', label: 'Silver', minLifetime: 1000, bonusPercent: 1 },
  { id: 'gold', label: 'Gold', minLifetime: 3000, bonusPercent: 2 },
  { id: 'platinum', label: 'Platinum', minLifetime: 10000, bonusPercent: 3 },
];

/**
 * ระดับ 1–5
 * คอม 15/14/13/11/10% · เลื่อนอัตโนมัติเมื่อยอดเดือนถึง · รักษายอดรีเซ็ตวันที่ 1
 * เลื่อนกลางเดือน ม.ค. → ตรวจรักษาเมื่อขึ้นวันที่ 1 มี.ค. (grace = เดือนที่เลื่อน)
 */
export const WRITER_TIERS: WriterTier[] = [
  {
    id: 't1', label: 'ระดับ 1', level: 1, promoteTarget: 0, maintainNeed: 0, feeBps: 1500,
    payoutsPerMonth: 1, payoutMin: 200, payoutMax: 20_000, canPromoBanner: false,
  },
  {
    id: 't2', label: 'ระดับ 2', level: 2, promoteTarget: 10_000, maintainNeed: 2_500, feeBps: 1400,
    payoutsPerMonth: 2, payoutMin: 200, payoutMax: 20_000, canPromoBanner: false,
  },
  {
    id: 't3', label: 'ระดับ 3', level: 3, promoteTarget: 30_000, maintainNeed: 7_500, feeBps: 1300,
    payoutsPerMonth: 4, payoutMin: 200, payoutMax: 20_000, canPromoBanner: false,
  },
  {
    id: 't4', label: 'ระดับ 4', level: 4, promoteTarget: 100_000, maintainNeed: 15_000, feeBps: 1100,
    payoutsPerMonth: null, payoutMin: 200, payoutMax: 20_000, canPromoBanner: true,
  },
  {
    id: 't5', label: 'ระดับ 5', level: 5, promoteTarget: 200_000, maintainNeed: 20_000, feeBps: 1000,
    payoutsPerMonth: null, payoutMin: 200, payoutMax: 20_000, canPromoBanner: true,
  },
];

/** ค่าเริ่มต้นเมื่อยังโหลด settings ไม่ได้ — ค่าจริงอยู่ที่ platform_settings.payout_extra_fee */
export const PAYOUT_EXTRA_FEE_DIAMOND = 20;

/**
 * อัตราแสดงผล: 1 Diamond = 1 บาท (ใช้แสดงในหน้าคำขอถอนเงิน)
 * ยังไม่มีคอลัมน์ในฐานข้อมูลสำหรับอัตราเป็นบาท — ค่า diamond_to_gold_rate เป็นอัตรา Gold ไม่ใช่บาท
 */
export const DIAMOND_TO_BAHT_RATE = 1;

const LEGACY_WRITER_TIER: Record<string, WriterTierId> = {
  base: 't1',
  plus: 't2',
  pro: 't3',
  elite: 't4',
};

export function normalizeWriterTierId(id: string | undefined | null): WriterTierId {
  if (!id) return 't1';
  if (WRITER_TIERS.some((t) => t.id === id)) return id;
  return LEGACY_WRITER_TIER[id] ?? 't1';
}

export function readerTierForLifetime(lifetime: number): ReaderTier {
  let current = READER_TIERS[0];
  for (const t of READER_TIERS) {
    if (lifetime >= t.minLifetime) current = t;
  }
  return current;
}

/** เลื่อนระดับตามยอดขายเดือนปัจจุบัน — ใช้ระดับสูงสุดที่ถึงเกณฑ์ promote */
export function writerTierForMonthSales(monthSales: number): WriterTier {
  let current = WRITER_TIERS[0];
  for (const t of WRITER_TIERS) {
    if (monthSales >= t.promoteTarget) current = t;
  }
  return current;
}

/** @deprecated ใช้ writerTierForMonthSales — คงชื่อเดิมไว้กัน import พัง */
export function writerTierForSales(monthSales: number): WriterTier {
  return writerTierForMonthSales(monthSales);
}

/**
 * ประเมินต้นเดือน: ถ้ายอดเดือนก่อนไม่ถึง maintainNeed ให้ลดได้สูงสุด 1 ระดับ
 * (ข้ามถ้า caller ส่งว่าอยู่ใน grace period หรือถูกล็อคโดยแอดมิน)
 */
export function evaluateWriterTierDrop(
  currentId: WriterTierId,
  prevMonthSales: number,
): WriterTierId {
  const id = normalizeWriterTierId(currentId);
  const idx = WRITER_TIERS.findIndex((t) => t.id === id);
  if (idx <= 0) return 't1';
  const current = WRITER_TIERS[idx];
  if (current.maintainNeed <= 0) return id;
  if (prevMonthSales >= current.maintainNeed) return id;
  return WRITER_TIERS[idx - 1].id;
}

export function feeBpsForWriterTier(id: WriterTierId | string): number {
  const norm = normalizeWriterTierId(id);
  return WRITER_TIERS.find((t) => t.id === norm)?.feeBps ?? 1500;
}

export function writerTierDef(id: WriterTierId | string): WriterTier {
  const norm = normalizeWriterTierId(id);
  return WRITER_TIERS.find((t) => t.id === norm) ?? WRITER_TIERS[0];
}

export function writerTierIndex(id: WriterTierId | string): number {
  return WRITER_TIERS.findIndex((t) => t.id === normalizeWriterTierId(id));
}

export function nextWriterPromoteTarget(currentId: WriterTierId | string): number | null {
  const idx = writerTierIndex(currentId);
  if (idx < 0 || idx >= WRITER_TIERS.length - 1) return null;
  return WRITER_TIERS[idx + 1].promoteTarget;
}

export function monthKeyBangkok(d = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Bangkok',
    year: 'numeric',
    month: '2-digit',
  }).formatToParts(d);
  const y = parts.find((p) => p.type === 'year')?.value ?? '1970';
  const m = parts.find((p) => p.type === 'month')?.value ?? '01';
  return `${y}-${m}`;
}

export function addMonthsIso(from: Date, months: number): string {
  const d = new Date(from.getTime());
  d.setMonth(d.getMonth() + months);
  return d.toISOString();
}
