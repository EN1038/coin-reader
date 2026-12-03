// วาดรูป Rich menu ของ LINE OA ด้วย canvas ในเบราว์เซอร์ (แถวเดียว 2500x843 แบ่งเท่า ๆ ตามจำนวนปุ่ม)
// รูปที่ LINE รับ: PNG/JPEG ไม่เกิน 1 MB — ปุ่ม/พื้นหลังสีเรียบ PNG จึงเล็กมาก

import type { LineMenuButton } from './api';

export const MENU_WIDTH = 2500;
export const MENU_HEIGHT = 843;
export const MENU_MAX_BYTES = 1_000_000;

export type MenuIconKey = 'globe' | 'coin' | 'chat' | 'help';

export const MENU_ICON_OPTIONS: Array<{ value: MenuIconKey; label: string }> = [
  { value: 'globe', label: 'เว็บ' },
  { value: 'coin', label: 'เหรียญ' },
  { value: 'chat', label: 'แชท' },
  { value: 'help', label: 'ช่วยเหลือ' },
];

// path ในกรอบ 24x24 (เส้นขอบ สไตล์เดียวกับ icons.tsx)
const ICON_PATHS: Record<MenuIconKey, string> = {
  globe:
    'M12 3a9 9 0 1 0 0 18a9 9 0 0 0 0-18Z M3 12h18 M12 3c2.5 2.6 3.8 5.6 3.8 9s-1.3 6.4-3.8 9c-2.5-2.6-3.8-5.6-3.8-9S9.5 5.6 12 3Z',
  coin:
    'M12 3a9 9 0 1 0 0 18a9 9 0 0 0 0-18Z M14.8 9.2c-.5-.8-1.5-1.2-2.8-1.2c-1.6 0-2.8.8-2.8 2s1.1 1.7 2.8 2c1.7.3 2.8.8 2.8 2s-1.2 2-2.8 2c-1.3 0-2.3-.4-2.8-1.2 M12 6.5V8 M12 16v1.5',
  chat: 'M4 5.5h16v11H10l-4.5 3.5v-3.5H4v-11Z M8 10h8 M8 13h5',
  help: 'M12 3a9 9 0 1 0 0 18a9 9 0 0 0 0-18Z M9.6 9.6a2.4 2.4 0 1 1 3.4 2.2c-.7.4-1 .9-1 1.7 M12 16.6v.2',
};

export function defaultIconFor(b: Pick<LineMenuButton, 'type' | 'value'>): MenuIconKey {
  if (b.type === 'message') return 'chat';
  if (/wallet|topup|coin|เติม/i.test(b.value)) return 'coin';
  return 'globe';
}

export function iconKeyFor(b: LineMenuButton): MenuIconKey {
  const k = b.icon as MenuIconKey | undefined;
  return k && Object.prototype.hasOwnProperty.call(ICON_PATHS, k) ? k : defaultIconFor(b);
}

const FONT = "'Sarabun','Noto Sans Thai','Leelawadee UI',Tahoma,sans-serif";

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/** ตัวอักษรย่อให้พอดีความกว้างช่อง (ไทยยาว ๆ ไม่ล้น) */
function fitFont(ctx: CanvasRenderingContext2D, text: string, maxWidth: number, start: number, min: number): number {
  let size = start;
  while (size > min) {
    ctx.font = `700 ${size}px ${FONT}`;
    if (ctx.measureText(text).width <= maxWidth) return size;
    size -= 6;
  }
  return min;
}

/** ปุ่มนี้แสดงไอคอน + ชื่อบนรูปเมนูหรือไม่ — ค่าเริ่มต้น "ซ่อน" (เปิดได้ทีละปุ่มด้วย show_label) */
export function menuShowsLabel(b: Pick<LineMenuButton, 'show_label'>): boolean {
  return b.show_label === true;
}

/** วาดรูปเต็มกรอบแบบ cover (ครอปกลาง ไม่บิดสัดส่วน) */
function drawCover(ctx: CanvasRenderingContext2D, img: ImageBitmap, x: number, y: number, w: number, h: number) {
  const scale = Math.max(w / img.width, h / img.height);
  const sw = w / scale;
  const sh = h / scale;
  ctx.drawImage(img, (img.width - sw) / 2, (img.height - sh) / 2, sw, sh, x, y, w, h);
}

/**
 * วาดเมนู · images[i] = รูปพื้นหลังของปุ่มที่ i (ไม่มี = ใช้สีปุ่ม)
 * รูปจะถูกทับด้วยเกรเดียนต์เข้มเล็กน้อยเพื่อให้ไอคอนและชื่อปุ่มอ่านง่าย
 */
export function drawRichMenu(
  canvas: HTMLCanvasElement,
  buttons: LineMenuButton[],
  bg: string,
  images: ReadonlyArray<ImageBitmap | null | undefined> = [],
): void {
  canvas.width = MENU_WIDTH;
  canvas.height = MENU_HEIGHT;
  const ctx = canvas.getContext('2d');
  if (!ctx || buttons.length === 0) return;

  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, MENU_WIDTH, MENU_HEIGHT);

  const n = buttons.length;
  const cellW = Math.floor(MENU_WIDTH / n);
  // ไม่มีขอบและมุมโค้ง: รูปเต็มช่องและชิดกันทุกด้าน
  const pad = 0;
  const radius = 0;

  buttons.forEach((b, i) => {
    const x = i * cellW;
    const w = i === n - 1 ? MENU_WIDTH - cellW * i : cellW;
    const cardX = x + pad;
    const cardY = pad;
    const cardW = w - pad * 2;
    const cardH = MENU_HEIGHT - pad * 2;

    ctx.fillStyle = b.color;
    roundRect(ctx, cardX, cardY, cardW, cardH, radius);
    ctx.fill();

    const img = images[i];
    const showLabel = menuShowsLabel(b);
    if (img) {
      ctx.save();
      roundRect(ctx, cardX, cardY, cardW, cardH, radius);
      ctx.clip();
      drawCover(ctx, img, cardX, cardY, cardW, cardH);
      // เงาเข้มช่วยให้ตัวอักษรอ่านง่าย — ไม่ใส่เมื่อซ่อนไอคอน/ชื่อ (รูปสะอาดตามต้นฉบับ)
      if (showLabel) {
        const shade = ctx.createLinearGradient(0, cardY, 0, cardY + cardH);
        shade.addColorStop(0, 'rgba(0,0,0,0.12)');
        shade.addColorStop(1, 'rgba(0,0,0,0.55)');
        ctx.fillStyle = shade;
        ctx.fillRect(cardX, cardY, cardW, cardH);
      }
      ctx.restore();
    }

    if (!showLabel) return;

    // ไอคอนกลางช่องด้านบน
    const iconSize = 230;
    const scale = iconSize / 24;
    const cx = cardX + cardW / 2;
    ctx.save();
    ctx.translate(cx - iconSize / 2, cardY + 110);
    ctx.scale(scale, scale);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.8;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.stroke(new Path2D(ICON_PATHS[iconKeyFor(b)]));
    ctx.restore();

    // ชื่อปุ่ม
    const size = fitFont(ctx, b.label, cardW - 70, 150, 60);
    ctx.font = `700 ${size}px ${FONT}`;
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    ctx.fillText(b.label, cx, cardY + cardH - 120);
  });
}

/** โหลดฟอนต์ให้พร้อมก่อนวาด (ไม่งั้น canvas ใช้ฟอนต์สำรองตอนแรก) */
export async function ensureMenuFonts(): Promise<void> {
  try {
    await Promise.all([
      document.fonts.load(`700 100px ${FONT}`, 'กขคabc'),
      document.fonts.ready,
    ]);
  } catch {
    /* ใช้ฟอนต์ระบบ */
  }
}

/** PNG ก่อน ถ้าเกิน 1 MB ลด JPEG ลงจนพอดี คืน base64 ล้วน (ไม่มี data: prefix) */
export async function canvasToMenuBase64(canvas: HTMLCanvasElement): Promise<string> {
  const toBlob = (type: string, q?: number) =>
    new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, q));

  let blob = await toBlob('image/png');
  if (!blob || blob.size > MENU_MAX_BYTES) {
    for (const q of [0.92, 0.85, 0.75, 0.6]) {
      blob = await toBlob('image/jpeg', q);
      if (blob && blob.size <= MENU_MAX_BYTES) break;
    }
  }
  if (!blob || blob.size > MENU_MAX_BYTES) throw new Error('IMAGE_TOO_LARGE');

  const bytes = new Uint8Array(await blob.arrayBuffer());
  let bin = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(bin);
}
