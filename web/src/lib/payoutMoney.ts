// คำนวณยอดถอนเป็นบาท: ใช้อัตราจากตั้งค่าแพลตฟอร์ม (หรืออัตราที่บันทึกไว้กับคำขอถอน) เท่านั้น — ห้ามฝังอัตราในโค้ด

/** ยอดโอนเป็นบาท = จำนวน Diamond × อัตรา (ปัดเป็นสตางค์) · ไม่มีอัตรา = null (ไม่เดาค่า) */
export function payoutBaht(diamond: number, rate: number | null | undefined): number | null {
  if (rate == null || !Number.isFinite(rate) || rate <= 0) return null;
  if (!Number.isFinite(diamond)) return null;
  return Math.round(diamond * rate * 100) / 100;
}

/** "1,234.50 บาท" หรือ "—" ถ้าคำนวณไม่ได้ */
export function formatBaht(value: number | null): string {
  if (value == null) return '—';
  return `${value.toLocaleString('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} บาท`;
}
