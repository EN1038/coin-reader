// เทสต์ตรวจ URL ช่องทางติดต่อท้ายเว็บ (ว่างได้ · ต้อง http/https เท่านั้น)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  activeContactLinks,
  contactValuesFrom,
  emptyContactValues,
  validateContactUrl,
} from '../src/lib/siteContactLinks.ts';

test('validateContactUrl: ว่างผ่าน, http/https ผ่าน', () => {
  assert.equal(validateContactUrl(''), null);
  assert.equal(validateContactUrl('   '), null);
  assert.equal(validateContactUrl('https://www.facebook.com/stockcomic'), null);
  assert.equal(validateContactUrl(' http://line.me/R/ti/p/@abc '), null);
});

test('validateContactUrl: โปรโตคอลอื่น / ไม่ใช่ URL / มีช่องว่าง = VAL-016', () => {
  for (const bad of ['javascript:alert(1)', 'ftp://x.com', 'data:text/html,hi', 'facebook.com/x', 'https://a b.com', 'https://']) {
    assert.equal(validateContactUrl(bad), 'VAL-016', bad);
  }
  assert.equal(validateContactUrl('https://x.com/' + 'a'.repeat(500)), 'VAL-016');
});

test('contactValuesFrom: เติมครบ 3 ช่อง และตัดคีย์แปลก', () => {
  const v = contactValuesFrom([
    { key: 'facebook', url: ' https://fb.com/a ' },
    { key: 'zzz' as never, url: 'https://evil' },
  ]);
  assert.deepEqual(v, { facebook: 'https://fb.com/a', line: '', x: '' });
  assert.deepEqual(contactValuesFrom(null), emptyContactValues());
});

test('activeContactLinks: เรียง facebook → line → x และข้ามช่องว่าง/URL เสีย', () => {
  const links = activeContactLinks({ facebook: '', line: 'https://line.me/x', x: 'javascript:alert(1)' });
  assert.deepEqual(links, [{ key: 'line', url: 'https://line.me/x' }]);
  const all = activeContactLinks({ facebook: 'https://f.com', line: 'https://l.com', x: 'https://x.com' });
  assert.deepEqual(all.map((l) => l.key), ['facebook', 'line', 'x']);
});
