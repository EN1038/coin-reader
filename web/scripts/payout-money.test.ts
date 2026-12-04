// เทสต์คำนวณยอดโอนเป็นบาทจากอัตราที่แอดมินตั้ง (ไม่ฝังอัตรา)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatBaht, payoutBaht } from '../src/lib/payoutMoney.ts';

test('payoutBaht: คูณตามอัตราและปัดสตางค์', () => {
  assert.equal(payoutBaht(500, 1), 500);
  assert.equal(payoutBaht(500, 0.35), 175);
  assert.equal(payoutBaht(333, 0.333333), 111);
  assert.equal(payoutBaht(1, 0.005), 0.01);
});

test('payoutBaht: ไม่มี/อัตราไม่ถูกต้อง = null (ไม่เดา)', () => {
  assert.equal(payoutBaht(100, null), null);
  assert.equal(payoutBaht(100, undefined), null);
  assert.equal(payoutBaht(100, 0), null);
  assert.equal(payoutBaht(100, -1), null);
  assert.equal(payoutBaht(100, Number.NaN), null);
  assert.equal(payoutBaht(Number.NaN, 1), null);
});

test('formatBaht', () => {
  assert.equal(formatBaht(null), '—');
  assert.equal(formatBaht(1234.5), '1,234.50 บาท');
});
