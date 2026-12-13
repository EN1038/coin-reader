export const SITE_ORIGIN = 'https://stockcomic.com';
export const BRAND_TITLE = 'Stock Comic';
export const DEFAULT_SHARE_IMAGE = SITE_ORIGIN + '/brand/og-share.jpg'; // 1200×630
export const DEFAULT_SHARE_IMAGE_SIZE = { width: 1200, height: 630 } as const;

export const PUBLIC_PAGES = {
  '/': ['Stock Comic | อ่านคอมิกและนิยายออนไลน์จากครีเอเตอร์', 'สำรวจคอมิกและนิยายออนไลน์จากครีเอเตอร์บน Stock Comic เลือกเรื่องตามหมวดหมู่ ติดตามผลงานที่สนใจ และอ่านตอนที่เปิดให้อ่านได้'],
  '/discover': ['ค้นหาคอมิกและนิยาย | Stock Comic', 'ค้นหาเรื่องที่อยากอ่าน และเลือกดูคอมิกกับนิยายตามหมวดหมู่บน Stock Comic'],
  '/ranking': ['อันดับคอมิกและนิยาย | Stock Comic', 'ดูอันดับเรื่องยอดนิยมและค้นพบคอมิกกับนิยายที่ผู้อ่านสนใจบน Stock Comic'],
  '/help': ['ศูนย์ช่วยเหลือ | Stock Comic', 'คำแนะนำเกี่ยวกับบัญชี การอ่าน และการติดต่อทีม Stock Comic'],
  '/guide': ['คู่มือการใช้งาน | Stock Comic', 'คู่มือเริ่มต้นใช้งาน Stock Comic สำหรับผู้อ่านและครีเอเตอร์'],
  '/legal/tos': ['ข้อกำหนดการใช้งาน | Stock Comic', 'อ่านข้อกำหนดการใช้งานบริการ Stock Comic สำหรับผู้อ่านและครีเอเตอร์'],
  '/legal/privacy': ['นโยบายความเป็นส่วนตัว | Stock Comic', 'ข้อมูลเกี่ยวกับการเก็บและใช้งานข้อมูลส่วนบุคคลของ Stock Comic'],
  '/legal/coins': ['นโยบายเหรียญ Gold | Stock Comic', 'อ่านเงื่อนไขการซื้อและใช้เหรียญ Gold บน Stock Comic'],
  '/legal/takedown': ['การแจ้งละเมิดลิขสิทธิ์ | Stock Comic', 'ดูวิธีแจ้งการละเมิดลิขสิทธิ์เกี่ยวกับเนื้อหาบน Stock Comic'],
} as const;

export function publicPage(path: string): readonly [string, string] | undefined {
  return Object.hasOwn(PUBLIC_PAGES, path) ? PUBLIC_PAGES[path as keyof typeof PUBLIC_PAGES] : undefined;
}

export function publicUrl(path: string): string {
  return SITE_ORIGIN + path;
}

export function escapeSeo(value: string): string {
  return value.replace(/[&<>"']/g, (char) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[char]!);
}

export function cleanSeoText(value: string | null | undefined, limit: number): string {
  const text = (value ?? '').replace(/\s+/gu, ' ').trim();
  const chars = Array.from(text);
  return chars.length > limit ? chars.slice(0, limit - 1).join('').trimEnd() + '…' : text;
}

export function safeJsonLd(value: Record<string, unknown>): string {
  return JSON.stringify(value).replace(/</g, '\\u003c');
}

export function seoHead(input: {
  title: string; description: string; path?: string; image?: string; structured?: Record<string, unknown>;
}): string {
  const t = escapeSeo(input.title);
  const d = escapeSeo(input.description);
  const u = input.path ? escapeSeo(publicUrl(input.path)) : null;
  const image = escapeSeo(input.image ?? DEFAULT_SHARE_IMAGE);
  return [
    `<title>${t}</title>`,
    `<meta name="description" content="${d}">`,
    u ? `<link rel="canonical" href="${u}">` : '<meta name="robots" content="noindex, follow">',
    '<meta property="og:site_name" content="Stock Comic">',
    '<meta property="og:type" content="website">',
    '<meta property="og:locale" content="th_TH">',
    `<meta property="og:title" content="${t}">`,
    `<meta property="og:description" content="${d}">`,
    u ? `<meta property="og:url" content="${u}">` : '',
    `<meta property="og:image" content="${image}">`,
    input.image ? '' : `<meta property="og:image:width" content="${DEFAULT_SHARE_IMAGE_SIZE.width}">`,
    input.image ? '' : `<meta property="og:image:height" content="${DEFAULT_SHARE_IMAGE_SIZE.height}">`,
    '<meta name="twitter:card" content="summary_large_image">',
    `<meta name="twitter:title" content="${t}">`,
    `<meta name="twitter:description" content="${d}">`,
    `<meta name="twitter:image" content="${image}">`,
    input.structured ? `<script type="application/ld+json">${safeJsonLd(input.structured)}</script>` : '',
  ].filter(Boolean).join('\n');
}
