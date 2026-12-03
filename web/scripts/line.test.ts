// เทสต์ LINE: ลายเซ็น webhook, state ของ LINE Login, ตัดสินคำตอบ, rich menu payload, อีเมลสำรอง, Quick Reply
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import {
  buildAuthorizeUrl,
  buildQuickReplyLabels,
  buildRichMenuPayload,
  eventUserId,
  isPlaceholderEmail,
  nonTextLabel,
  parseWebhookBody,
  placeholderEmailFor,
  planTextReply,
  resolveMenuUrl,
  safeNextPath,
  signLineState,
  textMessageWithQuickReply,
  verifyLineSignature,
  verifyLineState,
  type LineState,
  type ReplyConfig,
} from '../../api/_lib/line.ts';
import { buildEmailBindMail } from '../../api/_lib/authEmail.ts';
import { PLACEHOLDER_EMAIL_DOMAIN as WEB_DOMAIN, isPlaceholderEmail as webIsPlaceholder } from '../src/lib/realEmail.ts';
import { PLACEHOLDER_EMAIL_DOMAIN as API_DOMAIN } from '../../api/_lib/line.ts';

const SECRET = 'channel-secret-for-tests';

test('verifyLineSignature: ถูกต้อง / ผิด / ว่าง', async () => {
  const body = '{"events":[]}';
  const sig = createHmac('sha256', SECRET).update(body).digest('base64');
  assert.equal(await verifyLineSignature(SECRET, body, sig), true);
  assert.equal(await verifyLineSignature(SECRET, body + ' ', sig), false);
  assert.equal(await verifyLineSignature('other', body, sig), false);
  assert.equal(await verifyLineSignature(SECRET, body, ''), false);
  assert.equal(await verifyLineSignature(SECRET, body, null), false);
  assert.equal(await verifyLineSignature('', body, sig), false);
  assert.equal(await verifyLineSignature(SECRET, body, '%%%not-base64%%%'), false);
});

const baseState = (over: Partial<LineState> = {}): LineState => ({
  m: 'login',
  n: 'nonce1',
  c: 'client1',
  x: '/me',
  e: Date.now() + 60_000,
  ...over,
});

test('state: ลงนามแล้วตรวจผ่าน', async () => {
  const t = await signLineState(baseState(), SECRET);
  const s = await verifyLineState(t, SECRET);
  assert.equal(s?.n, 'nonce1');
  assert.equal(s?.c, 'client1');
});

test('state: หมดอายุ / secret ผิด / ถูกแก้ → ปฏิเสธ', async () => {
  const t = await signLineState(baseState({ e: Date.now() - 1 }), SECRET);
  assert.equal(await verifyLineState(t, SECRET), null);

  const ok = await signLineState(baseState(), SECRET);
  assert.equal(await verifyLineState(ok, 'wrong'), null);

  const [body, sig] = ok.split('.') as [string, string];
  const forged = Buffer.from(JSON.stringify({ ...baseState({ x: '/admin' }) })).toString('base64url');
  assert.equal(await verifyLineState(`${forged}.${sig}`, SECRET), null);
  assert.equal(await verifyLineState(`${body}.`, SECRET), null);
  assert.equal(await verifyLineState('garbage', SECRET), null);
});

test('state: โหมด link ต้องมี u', async () => {
  const noU = await signLineState(baseState({ m: 'link' }), SECRET);
  assert.equal(await verifyLineState(noU, SECRET), null);
  const withU = await signLineState(baseState({ m: 'link', u: 'user-1' }), SECRET);
  assert.equal((await verifyLineState(withU, SECRET))?.u, 'user-1');
});

test('safeNextPath: กัน open redirect', () => {
  assert.equal(safeNextPath('/wallet'), '/wallet');
  assert.equal(safeNextPath('//evil.com'), '/');
  assert.equal(safeNextPath('https://evil.com'), '/');
  assert.equal(safeNextPath('/\\evil.com'), '/');
  assert.equal(safeNextPath('/a\r\nb'), '/');
  assert.equal(safeNextPath(undefined, '/x'), '/x');
  assert.equal(safeNextPath('/' + 'a'.repeat(400)), '/');
});

test('buildAuthorizeUrl: มี scope/nonce/state', () => {
  const u = new URL(
    buildAuthorizeUrl({ channelId: '123', redirectUri: 'https://x.test/api/line-login', state: 's', nonce: 'n' }),
  );
  assert.equal(u.origin + u.pathname, 'https://access.line.me/oauth2/v2.1/authorize');
  assert.equal(u.searchParams.get('scope'), 'profile openid');
  assert.equal(u.searchParams.get('nonce'), 'n');
  assert.equal(u.searchParams.get('state'), 's');
  assert.equal(u.searchParams.get('redirect_uri'), 'https://x.test/api/line-login');
});

test('อีเมลสำรอง: รูปแบบ + โดเมนตรงกันทั้ง api/เว็บ', () => {
  const e = placeholderEmailFor('U1234ABCDEF');
  assert.equal(e, `line_u1234abcdef@${API_DOMAIN}`);
  assert.equal(isPlaceholderEmail(e), true);
  assert.equal(isPlaceholderEmail('real@gmail.com'), false);
  assert.equal(isPlaceholderEmail(null), false);
  assert.throws(() => placeholderEmailFor('bad id!'));
  assert.equal(WEB_DOMAIN, API_DOMAIN);
  assert.equal(webIsPlaceholder(e), true);
  assert.equal(webIsPlaceholder('real@gmail.com'), false);
});

const cfg: ReplyConfig = {
  welcome_message: 'สวัสดี',
  ack_message: 'รับเรื่องแล้ว',
  inquiry_prompt: 'พิมพ์คำถามได้เลย',
  auto_replies: [{ keywords: ['ราคา', 'Price'], reply: 'ราคาดูที่หน้าเติมเงิน' }],
  menu: [
    { label: 'เปิดเว็บ', type: 'uri', value: '/', color: '#2f6fed' },
    { label: 'สอบถาม', type: 'message', value: 'สอบถามแอดมิน', color: '#10b981' },
  ],
};

test('planTextReply: ปุ่มเมนู → menu, คีย์เวิร์ด → keyword, อื่น ๆ → support', () => {
  assert.deepEqual(planTextReply('  สอบถามแอดมิน ', cfg), { kind: 'menu', reply: 'พิมพ์คำถามได้เลย' });
  assert.deepEqual(planTextReply('ขอทราบราคาหน่อย', cfg), { kind: 'keyword', reply: 'ราคาดูที่หน้าเติมเงิน' });
  assert.deepEqual(planTextReply('PRICE?', cfg), { kind: 'keyword', reply: 'ราคาดูที่หน้าเติมเงิน' });
  assert.deepEqual(planTextReply('เติมเงินไม่เข้า', cfg), { kind: 'support' });
  assert.deepEqual(planTextReply('   ', cfg), { kind: 'support' });
});

test('resolveMenuUrl + buildRichMenuPayload', () => {
  assert.equal(resolveMenuUrl('/wallet/topup', 'https://s.test/'), 'https://s.test/wallet/topup');
  assert.equal(resolveMenuUrl('https://other.test/a', 'https://s.test'), 'https://other.test/a');
  // พาธภาษาไทยต้องถูกเข้ารหัส (LINE ไม่รับ URL ที่มีอักษรไทยตรง ๆ)
  assert.equal(resolveMenuUrl('/สอบถาม', 'https://s.test'), 'https://s.test' + encodeURI('/สอบถาม'));
  assert.equal(resolveMenuUrl('/a b', 'https://s.test'), 'https://s.test/a%20b');
  assert.throws(() => resolveMenuUrl('https://', 'https://s.test'));

  const three = [
    { label: 'เปิดเว็บ', type: 'uri' as const, value: '/', color: '#111111' },
    { label: 'เติมเงิน', type: 'uri' as const, value: '/wallet/topup', color: '#222222' },
    { label: 'สอบถาม', type: 'message' as const, value: 'สอบถามแอดมิน', color: '#333333' },
  ];
  const p = buildRichMenuPayload(three, 'เมนู', 'https://s.test') as {
    size: { width: number; height: number };
    areas: Array<{ bounds: { x: number; width: number }; action: { type: string; uri?: string; text?: string } }>;
  };
  assert.deepEqual(p.size, { width: 2500, height: 843 });
  assert.equal(p.areas.length, 3);
  assert.equal(p.areas[0]!.bounds.x, 0);
  const total = p.areas.reduce((s, a) => s + a.bounds.width, 0);
  assert.equal(total, 2500);
  assert.equal(p.areas[2]!.bounds.x + p.areas[2]!.bounds.width, 2500);
  assert.equal(p.areas[1]!.action.uri, 'https://s.test/wallet/topup');
  assert.equal(p.areas[2]!.action.text, 'สอบถามแอดมิน');

  assert.throws(() => buildRichMenuPayload(three.slice(0, 1), 'x', 'https://s.test'));
  assert.throws(() => buildRichMenuPayload([...three, ...three], 'x', 'https://s.test'));
});

test('parseWebhookBody / eventUserId / nonTextLabel', () => {
  assert.equal(parseWebhookBody('not json'), null);
  assert.equal(parseWebhookBody('{"a":1}'), null);
  const ev = parseWebhookBody('{"events":[{"type":"message","source":{"type":"user","userId":"U1234abcd"}},1,null]}');
  assert.equal(ev?.length, 1);
  assert.equal(eventUserId(ev![0]!), 'U1234abcd');
  assert.equal(eventUserId({ source: { type: 'group', userId: 'U1234abcd' } }), null);
  assert.equal(eventUserId({ source: { type: 'user', userId: 'x y' } }), null);
  assert.equal(nonTextLabel('image'), '[รูปภาพ]');
  assert.equal(nonTextLabel('weird'), '[weird]');
});

test('buildEmailBindMail: ใส่รหัสและตรวจรูปแบบ', () => {
  const m = buildEmailBindMail('a@b.com', '123456');
  assert.ok(m);
  assert.equal(m!.to, 'a@b.com');
  assert.ok(m!.html.includes('123456'));
  assert.ok(m!.text.includes('123456'));
  assert.equal(buildEmailBindMail('a@b.com', '12ab56'), null);
  assert.equal(buildEmailBindMail('not-an-email', '123456'), null);
});

test('buildQuickReplyLabels: เมนูหลักไม่มีปุ่มกลับ โหนดอื่นมี ปุ่มคุยกับแอดมินอยู่ท้ายเสมอ ไม่เกิน 13', () => {
  assert.deepEqual(buildQuickReplyLabels(['เติมเหรียญ', 'ถอนเงิน'], true), ['เติมเหรียญ', 'ถอนเงิน', 'คุยกับแอดมิน']);
  assert.deepEqual(buildQuickReplyLabels(['ลืมรหัสผ่าน'], false), ['ลืมรหัสผ่าน', 'เมนูหลัก', 'คุยกับแอดมิน']);
  const many = Array.from({ length: 12 }, (_, i) => `ตัวเลือก${i}`);
  const labels = buildQuickReplyLabels(many, false);
  assert.equal(labels.length, 12);
  assert.equal(labels.at(-1), 'คุยกับแอดมิน');
  assert.ok(labels.length <= 13);
  assert.equal(buildQuickReplyLabels([], true).length, 1);
});

test('textMessageWithQuickReply: แนบ quickReply เฉพาะเมื่อมีปุ่ม และ label ไม่เกิน 20 ตัว', () => {
  const plain = textMessageWithQuickReply('สวัสดี', []);
  assert.equal(plain.type, 'text');
  assert.equal('quickReply' in plain, false);

  const long = 'ก'.repeat(30);
  const withQr = textMessageWithQuickReply('เลือกหัวข้อ', [long]) as {
    quickReply: { items: Array<{ type: string; action: { type: string; label: string; text: string } }> };
  };
  assert.equal(withQr.quickReply.items.length, 1);
  assert.equal(withQr.quickReply.items[0]!.type, 'action');
  assert.equal(withQr.quickReply.items[0]!.action.type, 'message');
  assert.equal(withQr.quickReply.items[0]!.action.label.length, 20);
  assert.equal(withQr.quickReply.items[0]!.action.text, long);
});
