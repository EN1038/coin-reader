import { LEGAL_ENTITY_NAME, PRODUCT_NAME } from './brand';
import { LEGAL_PRIVACY_INTRO, LEGAL_PRIVACY_SECTIONS } from './legalPrivacy';
import { LEGAL_TOS_EFFECTIVE, LEGAL_TOS_SECTIONS, LEGAL_TOS_VERSION } from './legalTos';
import type { LegalPageId, LegalPageDoc } from './types';
import {
  WRITER_POLICY_DEFAULT_TITLE,
  WRITER_POLICY_DEFAULT_VERSION,
  buildWriterPolicyHtml,
} from './writerPolicyHtml';

function esc(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function sectionsToHtml(
  sections: Array<{ title: string; blocks: Array<{ kind: string; text?: string; items?: string[] }> }>,
  intro?: string,
): string {
  const parts: string[] = [];
  if (intro) parts.push(`<p>${esc(intro)}</p>`);
  for (const sec of sections) {
    parts.push(`<h2>${esc(sec.title)}</h2>`);
    for (const block of sec.blocks) {
      if (block.kind === 'p' && block.text) {
        parts.push(`<p>${esc(block.text)}</p>`);
      } else if (block.kind === 'ul' && block.items?.length) {
        parts.push(`<ul>${block.items.map((i) => `<li>${esc(i)}</li>`).join('')}</ul>`);
      }
    }
  }
  return parts.join('\n');
}

const COINS_HTML = `
<div class="callout"><p>Gold ของนักอ่านคืนเป็นเงินสดไม่ได้ · Diamond ของ Creator ถอนธนาคารได้ตามเงื่อนไข หรือแลกเป็น Gold ตามอัตราที่แพลตฟอร์มกำหนด</p></div>
<h2>1. สกุลเงินในระบบ</h2>
<p>${esc(PRODUCT_NAME)} ใช้หน่วยดิจิทัลภายในแพลตฟอร์ม 2 สกุล:</p>
<ul>
<li><strong>Gold</strong> — สำหรับนักอ่านทั่วไป ใช้เติมเงินเข้าสู่ระบบแล้วซื้อตอน/เนื้อหาตามราคาที่ Creator กำหนด</li>
<li><strong>Diamond</strong> — สำหรับ Creator เป็นรายได้ที่ได้จากยอดที่ผู้อ่านจ่ายด้วย Gold หลังหักค่าคอมมิชชันของแพลตฟอร์ม</li>
</ul>
<h2>2. Gold (นักอ่าน)</h2>
<ul>
<li>เติมเงินเข้าแพลตฟอร์มเพื่อรับ Gold (รวมโบนัสแพ็กถ้ามี)</li>
<li>ใช้ซื้อตอนหรือเนื้อหาที่ติดราคา Gold</li>
<li><strong>ไม่สามารถขอคืนเงินสด</strong> โอนให้ผู้อื่น หรือแลกกลับเป็นเงินนอกระบบ</li>
<li>Gold คงเหลือจะใช้ไม่ได้เมื่อปิดบัญชี</li>
</ul>
<h2>3. Diamond (Creator)</h2>
<ul>
<li>เมื่อผู้อ่านจ่าย Gold Creator ได้ Diamond ตามอัตราส่วนหลังหักค่าคอม</li>
<li>อัตราค่าคอมอาจลดลงตามระดับ Creator</li>
<li>ถอนเข้าบัญชีธนาคารได้ตามเงื่อนไขแพลตฟอร์ม หลังแอดมินอนุมัติคำขอ</li>
<li>หรือแลกเป็น Gold ตามอัตราที่ตั้งค่าไว้ เพื่อใช้ในฐานะผู้อ่าน</li>
</ul>
<h2>4. ของที่คืนไม่ได้ (Gold)</h2>
<ul>
<li>Gold ที่เติมแล้ว รวมโบนัสแพ็กและโบนัสหลอดเติม</li>
<li>Gold ที่ใช้ปลดล็อกหรือสนับสนุน Creator แล้ว</li>
</ul>
<h2>5. เนื้อหาถูกระงับ / takedown</h2>
<p>เมื่อเรื่องถูกนำออกเนื่องจากละเมิดลิขสิทธิ์หรือถูกระงับ <strong>ไม่คืน Gold</strong> ให้ผู้อ่าน ขั้นตอนแจ้งละเมิด คำโต้แย้ง และนโยบายผู้ละเมิดซ้ำอยู่ในข้อกำหนดการใช้ของ ${esc(PRODUCT_NAME)} และหน้า /legal/takedown</p>
<h2>6. ติดต่อ</h2>
<p>คำถามเกี่ยวกับเหรียญและสิทธิ: ติดต่อ ${esc(LEGAL_ENTITY_NAME)} ผ่านศูนย์ช่วยเหลือบนแพลตฟอร์ม</p>
`.trim();

export const LEGAL_PAGE_DEFAULTS: Record<LegalPageId, LegalPageDoc> = {
  tos: {
    id: 'tos',
    title: 'ข้อกำหนดการใช้',
    version: LEGAL_TOS_VERSION,
    effective_label: LEGAL_TOS_EFFECTIVE,
    body_html: sectionsToHtml(LEGAL_TOS_SECTIONS),
  },
  privacy: {
    id: 'privacy',
    title: 'ความเป็นส่วนตัว',
    version: 'privacy-v2',
    effective_label: '16 พ.ย. 2569 (Asia/Bangkok)',
    body_html: sectionsToHtml(LEGAL_PRIVACY_SECTIONS, LEGAL_PRIVACY_INTRO),
  },
  coins: {
    id: 'coins',
    title: 'นโยบายเหรียญ',
    version: 'coins-v1',
    effective_label: '15 พ.ย. 2569',
    body_html: COINS_HTML,
  },
  writer: {
    id: 'writer',
    title: WRITER_POLICY_DEFAULT_TITLE,
    version: WRITER_POLICY_DEFAULT_VERSION,
    effective_label: '',
    body_html: buildWriterPolicyHtml(),
  },
  guide: {
    id: 'guide',
    title: 'คู่มือการใช้งาน',
    version: 'guide-v1',
    effective_label: '',
    body_html: '<p>กำลังจัดทำคู่มือการใช้งาน — เร็ว ๆ นี้</p>',
  },
};

export function isPlaceholderLegalBody(html: string | null | undefined): boolean {
  const t = (html || '').trim();
  if (!t) return true;
  return t.includes('เนื้อหาเริ่มต้น — แอดมินแก้ไขได้ที่หลังบ้าน');
}
