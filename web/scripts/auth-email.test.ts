// เทสต์เมลยืนยันตัวตน: ลายเซ็น Send Email Hook + เทมเพลตภาษาไทย
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { verifyStandardWebhook } from '../../api/_lib/standardWebhooks.ts';
import {
  buildAuthEmail,
  buildEmailBindMail,
  buildPayoutOtpMail,
  renderEventEmail,
  type AuthHookPayload,
} from '../../api/_lib/authEmail.ts';

const RAW_SECRET = Buffer.from('test-secret-bytes-0123456789abcdef').toString('base64');
const SECRET = `v1,whsec_${RAW_SECRET}`;
const SUPABASE_URL = 'https://proj.supabase.co';

async function sign(id: string, ts: number, body: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    Buffer.from(RAW_SECRET, 'base64'),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const mac = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${id}.${ts}.${body}`));
  return `v1,${Buffer.from(mac).toString('base64')}`;
}

test('ลายเซ็นถูกต้อง → ผ่าน', async () => {
  const now = Math.floor(Date.now() / 1000);
  const body = '{"a":1}';
  const sig = await sign('msg_1', now, body);
  const ok = await verifyStandardWebhook({
    secret: SECRET, id: 'msg_1', timestamp: String(now), signature: sig, body,
  });
  assert.equal(ok, true);
});

test('body ถูกแก้ → ไม่ผ่าน', async () => {
  const now = Math.floor(Date.now() / 1000);
  const sig = await sign('msg_1', now, '{"a":1}');
  const ok = await verifyStandardWebhook({
    secret: SECRET, id: 'msg_1', timestamp: String(now), signature: sig, body: '{"a":2}',
  });
  assert.equal(ok, false);
});

test('timestamp เก่าเกิน 5 นาที → ไม่ผ่าน (กัน replay)', async () => {
  const old = Math.floor(Date.now() / 1000) - 600;
  const body = '{}';
  const sig = await sign('msg_1', old, body);
  const ok = await verifyStandardWebhook({
    secret: SECRET, id: 'msg_1', timestamp: String(old), signature: sig, body,
  });
  assert.equal(ok, false);
});

test('ไม่มี header → ไม่ผ่าน', async () => {
  const ok = await verifyStandardWebhook({
    secret: SECRET, id: null, timestamp: null, signature: null, body: '{}',
  });
  assert.equal(ok, false);
});

test('signature หลายค่าในหัวเดียว ค่าที่ถูกต้องตัวใดตัวหนึ่งผ่าน', async () => {
  const now = Math.floor(Date.now() / 1000);
  const body = '{}';
  const good = await sign('msg_2', now, body);
  const ok = await verifyStandardWebhook({
    secret: SECRET, id: 'msg_2', timestamp: String(now), signature: `v1,AAAA ${good}`, body,
  });
  assert.equal(ok, true);
});

test('signup → ส่งรหัส 6 หลัก หัวข้อภาษาไทย ไม่มีลิงก์', () => {
  const payload: AuthHookPayload = {
    user: { email: 'a@example.com' },
    email_data: { token: '123456', token_hash: 'th', email_action_type: 'signup' },
  };
  const mail = buildAuthEmail(payload, SUPABASE_URL);
  assert.ok(mail);
  assert.equal(mail.to, 'a@example.com');
  assert.match(mail.subject, /ยืนยันอีเมล/);
  assert.match(mail.html, />123456</);
  assert.match(mail.text, /รหัส: 123456/);
  assert.doesNotMatch(mail.html, /auth\/v1\/verify/);
});

test('magiclink (OTP) → ส่งรหัส 6 หลัก', () => {
  const mail = buildAuthEmail(
    { user: { email: 'a@example.com' }, email_data: { token: '654321', email_action_type: 'magiclink' } },
    SUPABASE_URL,
  );
  assert.ok(mail);
  assert.match(mail.subject, /รหัสเข้าสู่ระบบ/);
  assert.match(mail.html, />654321</);
});

test('รหัสถอนเงิน (ระบบเราส่ง) → 6 หลักเท่านั้น หัวข้อตรงกับหน้าถอนเงิน', () => {
  const mail = buildPayoutOtpMail('a@example.com', '123456');
  assert.ok(mail);
  assert.equal(mail.to, 'a@example.com');
  assert.match(mail.subject, /^รหัสยืนยันการถอนเงิน - /);
  assert.match(mail.html, />123456</);
  assert.match(mail.text, /รหัส: 123456/);
  assert.equal(buildPayoutOtpMail('a@example.com', '12345678'), null);
  assert.equal(buildPayoutOtpMail('a@example.com', '12345'), null);
  assert.equal(buildPayoutOtpMail('no-at-sign', '123456'), null);
});

test('recovery → ลิงก์ verify ใช้ token_hash และ redirect_to ที่ encode แล้ว', () => {
  const mail = buildAuthEmail(
    {
      user: { email: 'a@example.com' },
      email_data: {
        token_hash: 'abc123',
        redirect_to: 'https://stockcomic.com/auth/reset?x=1',
        email_action_type: 'recovery',
      },
    },
    SUPABASE_URL,
  );
  assert.ok(mail);
  const expected = `${SUPABASE_URL}/auth/v1/verify?token=abc123&type=recovery&redirect_to=${encodeURIComponent('https://stockcomic.com/auth/reset?x=1')}`;
  assert.ok(mail.text.includes(expected));
  // ใน HTML ต้อง escape & เป็น &amp; ใน attribute href
  assert.ok(mail.html.includes(`href="${expected.replace(/&/g, '&amp;')}"`));
  assert.match(mail.subject, /รีเซ็ตรหัสผ่าน/);
});

test('dashboard recovery and invite always land on the password form', () => {
  for (const email_action_type of ['recovery', 'invite']) {
    for (const redirect_to of [undefined, 'https://stockcomic.com/', 'https://example.org/']) {
      const mail = buildAuthEmail({
        user: { email: 'a@example.com' },
        email_data: { email_action_type, token_hash: 'abc123', redirect_to },
      }, SUPABASE_URL);
      assert.ok(mail?.text.includes('redirect_to=' + encodeURIComponent('https://stockcomic.com/auth/reset')));
    }
  }
});

test('email_change → ส่งไปที่อีเมลใหม่', () => {
  const mail = buildAuthEmail(
    {
      user: { email: 'old@example.com', new_email: 'new@example.com' },
      email_data: { token: '111222', email_action_type: 'email_change' },
    },
    SUPABASE_URL,
  );
  assert.ok(mail);
  assert.equal(mail.to, 'new@example.com');
});

test('payload ไม่ถูกต้อง → null', () => {
  assert.equal(buildAuthEmail({ user: { email: 'a@example.com' }, email_data: { email_action_type: 'unknown' } }, SUPABASE_URL), null);
  assert.equal(buildAuthEmail({ user: {}, email_data: { token: '123456', email_action_type: 'signup' } }, SUPABASE_URL), null);
  assert.equal(buildAuthEmail({ user: { email: 'a@example.com' }, email_data: { token: 'abc', email_action_type: 'signup' } }, SUPABASE_URL), null);
  assert.equal(buildAuthEmail({ user: { email: 'a@example.com' }, email_data: { email_action_type: 'recovery' } }, SUPABASE_URL), null);
});

// ── หัวข้อ (subject) ต้องตรงกับหัวข้อในเนื้อเมล (ไม่นับส่วน " - Stock Comic") ──
const APP_SUFFIX = ' - Stock Comic';
function assertSubjectMatchesHeading(subject: string, heading: string, label: string) {
  assert.equal(subject.replace(new RegExp(`${APP_SUFFIX}$`), ''), heading, `${label}: subject "${subject}" ไม่ตรงกับหัวข้อ "${heading}"`);
  assert.ok(heading.length > 0, `${label}: หัวข้อว่าง`);
}

test('ทุกประเภทของ Supabase Auth: subject ตรงกับหัวข้อในเมล', () => {
  const codeTypes = ['signup', 'magiclink', 'email_change', 'reauthentication'];
  const linkTypes = ['recovery', 'invite'];
  for (const t of codeTypes) {
    const mail = buildAuthEmail(
      { user: { email: 'a@example.com' }, email_data: { token: '123456', email_action_type: t } },
      SUPABASE_URL,
    );
    assert.ok(mail, t);
    assertSubjectMatchesHeading(mail.subject, mail.heading, t);
    assert.ok(mail.html.includes(mail.heading), `${t}: หัวข้อไม่อยู่ในเนื้อเมล`);
  }
  for (const t of linkTypes) {
    const mail = buildAuthEmail(
      { user: { email: 'a@example.com' }, email_data: { token_hash: 'abc', email_action_type: t } },
      SUPABASE_URL,
    );
    assert.ok(mail, t);
    assertSubjectMatchesHeading(mail.subject, mail.heading, t);
    assert.ok(mail.html.includes(mail.heading), `${t}: หัวข้อไม่อยู่ในเนื้อเมล`);
  }
});

test('เมลผูกอีเมล LINE และเมลรหัสถอนเงิน: subject ตรงกับหัวข้อ', () => {
  const bind = buildEmailBindMail('a@example.com', '123456');
  assert.ok(bind);
  assertSubjectMatchesHeading(bind.subject, bind.heading, 'bind');
  const payout = buildPayoutOtpMail('a@example.com', '123456');
  assert.ok(payout);
  assertSubjectMatchesHeading(payout.subject, payout.heading, 'payout_otp');
});

test('เมลแจ้งเหตุการณ์ทุกประเภท: subject ตรงกับหัวข้อในเมล', () => {
  const samples: Array<[string, Record<string, unknown>]> = [
    ['payout.requested', { amount: 100 }],
    ['payout.approved', { amount: 100 }],
    ['payout.rejected', { amount: 100, note: 'เอกสารไม่ชัด' }],
    ['payout.paid', { amount: 100, paid_at: '2026-12-04T02:00:00Z' }],
    ['topup.receipt', { amount_thb: 100, coins: 100, completed_at: '2026-12-04T02:00:00Z' }],
    ['topup.slip_reviewed', {}],
    ['creator.approved', { display_name: 'นักเขียน' }],
    ['creator.rejected', {}],
    ['free_coin.expiring', { amount: 50, expires_at: '2026-12-10T02:00:00Z' }],
  ];
  for (const [type, payload] of samples) {
    const mail = renderEventEmail(type, payload, { name: '', appUrl: 'https://stockcomic.com' });
    assert.ok(mail, type);
    assertSubjectMatchesHeading(mail.subject, mail.heading, type);
    assert.ok(mail.html.includes(mail.heading), `${type}: หัวข้อไม่อยู่ในเนื้อเมล`);
  }
});
