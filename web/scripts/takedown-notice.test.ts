import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { COPYRIGHT_CONTACT_PLACEHOLDER, copyrightContactIsPlaceholder } from '../src/lib/copyrightContact.ts';
import { takedownNoticeError } from '../src/lib/takedownNotice.ts';

const tos = readFileSync(new URL('../src/lib/legalTos.ts', import.meta.url), 'utf8');
const defaults = readFileSync(new URL('../src/lib/legalDefaults.ts', import.meta.url), 'utf8');

let passed = 0;
const ok = (cond: unknown, label: string) => {
  assert.ok(cond, label);
  console.log(`PASS ${++passed}: ${label}`);
};

const base = {
  reporter_name: 'สมชาย ใจดี',
  reporter_email: 'rights@studio.test',
  reporter_phone: '',
  work_url: 'https://stockcomic.example/works/demo',
  detail: 'งานต้นฉบับถูกคัดลอกทั้งตอนโดยไม่ได้รับอนุญาต',
  evidence: '',
  sworn: true,
};

ok(takedownNoticeError(base) === null, 'complete notice passes');
ok(takedownNoticeError({ ...base, sworn: false }) === 'GOOD_FAITH_REQUIRED', 'good faith is required');
ok(takedownNoticeError({ ...base, reporter_email: 'not-an-email' }) === 'INVALID_EMAIL', 'email is checked');
ok(takedownNoticeError({ ...base, detail: 'สั้นไป' }) === 'CLAIM_TOO_SHORT', 'claim must be at least 20 characters');
ok(copyrightContactIsPlaceholder(COPYRIGHT_CONTACT_PLACEHOLDER), 'shipped contact is a placeholder');
ok(
  !copyrightContactIsPlaceholder({
    agent_name: 'บริษัท สต็อกคอมิก จำกัด',
    address: '99 ถนนตัวอย่าง แขวงตัวอย่าง เขตตัวอย่าง กรุงเทพฯ 10110',
    phone: '02-000-0000',
    email: 'copyright@stockcomic.co.th',
  }),
  'a real contact is not flagged',
);
ok(!tos.includes('Stock Manga') && !defaults.includes('Stock Manga'), 'terms fallback does not say Stock Manga');
ok(tos.includes('PRODUCT_NAME'), 'terms name the product constant Stock Comic');
ok(tos.includes('มาตรา 43/1'), 'terms include the repeat-infringer policy');
ok(tos.includes('มาตรา 43/6'), 'terms include notice and counter-notice');
ok(tos.includes("LEGAL_TOS_VERSION = 'tos-v3'"), 'terms version is tos-v3');

console.log(`takedown notice tests passed: ${passed}`);
