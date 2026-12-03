// เทสต์เทมเพลตเมลแจ้งเหตุการณ์ (ถอนเงิน / ใบเสร็จ / Creator / สลิป / เหรียญฟรี)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { renderEventEmail } from '../../api/_lib/authEmail.ts';

const CTX = { name: 'สมชาย', appUrl: 'https://stockcomic.com/' };

const TYPES: Array<[string, Record<string, unknown>]> = [
  ['payout.requested', { amount: 1500 }],
  ['payout.approved', { amount: 1500 }],
  ['payout.rejected', { amount: 1500, note: 'เลขบัญชีไม่ตรงกับชื่อ' }],
  ['payout.paid', { amount: 1500, paid_at: '2026-12-03T08:00:00Z' }],
  ['topup.receipt', { amount_thb: 100, coins: 100, bonus_coins: 10, charge_id: 'chrg_test_123', completed_at: '2026-12-03T08:00:00Z' }],
  ['topup.slip_reviewed', { slip_id: 's1' }],
  ['creator.approved', { display_name: 'นักเขียนทดสอบ' }],
  ['creator.rejected', { display_name: 'นักเขียนทดสอบ' }],
  ['free_coin.expiring', { amount: 50, expires_at: '2026-12-04T08:00:00Z' }],
];

test('ทุกประเภทเหตุการณ์สร้างเมลได้ มีหัวข้อ เนื้อหา และชื่อผู้รับ', () => {
  for (const [type, payload] of TYPES) {
    const mail = renderEventEmail(type, payload, CTX);
    assert.ok(mail, type);
    assert.ok(mail.subject.includes('Stock Comic'), `${type} subject`);
    assert.ok(mail.html.includes('สมชาย'), `${type} ชื่อผู้รับ`);
    assert.ok(mail.text.length > 20, `${type} text`);
  }
});

test('ประเภทที่ไม่รู้จัก → null', () => {
  assert.equal(renderEventEmail('foo.bar', {}, CTX), null);
  assert.equal(renderEventEmail('auth.signup', {}, CTX), null);
});

test('ลิงก์ปุ่มต่อกับ appUrl โดยไม่มี // ซ้อน', () => {
  const mail = renderEventEmail('topup.receipt', TYPES[4][1], CTX);
  assert.ok(mail);
  assert.ok(mail.text.includes('https://stockcomic.com/wallet'));
  assert.ok(!mail.text.includes('.com//'));
});

test('ใบเสร็จแสดงโบนัสเฉพาะเมื่อมี และมีเลขอ้างอิง', () => {
  const withBonus = renderEventEmail('topup.receipt', TYPES[4][1], CTX);
  assert.ok(withBonus && withBonus.text.includes('โบนัส') && withBonus.text.includes('chrg_test_123'));
  const noBonus = renderEventEmail('topup.receipt', { amount_thb: 100, coins: 100, bonus_coins: 0 }, CTX);
  assert.ok(noBonus && !noBonus.text.includes('โบนัส'));
});

test('ปฏิเสธการถอนแสดงเหตุผล / ถ้าไม่มีเหตุผลก็ไม่แสดงหัวข้อเหตุผล', () => {
  const withNote = renderEventEmail('payout.rejected', TYPES[2][1], CTX);
  assert.ok(withNote && withNote.text.includes('เลขบัญชีไม่ตรงกับชื่อ'));
  const noNote = renderEventEmail('payout.rejected', { amount: 10, note: '' }, CTX);
  assert.ok(noNote && !noNote.text.includes('เหตุผล'));
});

test('ข้อความจากผู้ใช้/แอดมินถูก escape ใน HTML', () => {
  const mail = renderEventEmail('payout.rejected', { amount: 1, note: '<script>alert(1)</script>' }, { ...CTX, name: '<b>x</b>' });
  assert.ok(mail);
  assert.ok(!mail.html.includes('<script>'));
  assert.ok(!mail.html.includes('<b>x</b>'));
  assert.ok(mail.html.includes('&lt;script&gt;'));
});

test('payload ว่างหรือค่าแปลก ไม่ทำให้พัง', () => {
  for (const [type] of TYPES) {
    const mail = renderEventEmail(type, {}, { name: '', appUrl: 'https://x.test' });
    assert.ok(mail, type);
    assert.ok(!mail.text.includes('NaN') && !mail.text.includes('undefined'), type);
  }
});

test('เมลแจ้งเหตุการณ์ไม่มีข้อความเตือนเรื่องรหัส OTP', () => {
  for (const [type, payload] of TYPES) {
    const mail = renderEventEmail(type, payload, CTX);
    assert.ok(mail && !mail.html.includes('อย่าเปิดเผยรหัส'), type);
  }
});
