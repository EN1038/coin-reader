/**
 * Twilight Collection · Phase 5 — Identity Card renderer / exporter.
 *
 * Canvas-first (PNG is the primary export). Text is drawn with the CSS fonts already loaded by the
 * app (`--font-head` / `--font-body`, i.e. Prompt / Noto Sans Thai) so Thai glyphs render correctly.
 * SVG is an extra, best-effort fallback only.
 *
 * The same `renderIdentityCard()` powers the on-screen preview AND the exported file, so what the
 * user sees is exactly what they download.
 *
 * Input is the privacy-filtered `preview` payload returned by collection_get_my_identity_card /
 * collection_get_public_identity_card — this module never fetches data and never receives
 * wallet / payout / transaction data.
 */

export type IdentityCardKind = 'reader' | 'creator';

export interface IdentityExportSize {
  id: 'square' | 'story' | 'og';
  label: string;
  hint: string;
  width: number;
  height: number;
}

export const IDENTITY_EXPORT_SIZES: IdentityExportSize[] = [
  { id: 'square', label: '1080×1080', hint: 'โพสต์สี่เหลี่ยม', width: 1080, height: 1080 },
  { id: 'story', label: '1080×1920', hint: 'สตอรี่ / แนวตั้ง', width: 1080, height: 1920 },
  { id: 'og', label: '1200×630', hint: 'ลิงก์พรีวิว (Open Graph)', width: 1200, height: 630 },
];

export interface IdentityCardModel {
  kind: IdentityCardKind;
  displayName: string;
  avatarUrl?: string | null;
  bio?: string | null;
  identityLabel?: string | null;
  /** Already formatted for display (Thai). */
  memberSince?: string | null;
  stats: Array<{ key: string; label: string; value: number }>;
  categories: string[];
  achievements: string[];
  frameUrl?: string | null;
  backgroundUrl?: string | null;
  accent: string;
  watermark: string;
}

const DEFAULT_ACCENT = '#7c6cff';
const DEFAULT_WATERMARK = 'Twilight Collection';

export const IDENTITY_STAT_LABELS: Record<string, string> = {
  // reader
  unique_chapters: 'ตอนที่อ่าน',
  unique_works: 'เรื่องที่อ่าน',
  completed_works: 'เรื่องที่จบ',
  creators_read: 'นักสร้างที่อ่าน',
  // creator
  published_works: 'ผลงานที่เผยแพร่',
  published_chapters: 'ตอนที่เผยแพร่',
  followers: 'ผู้ติดตาม',
  unique_readers: 'ผู้อ่านไม่ซ้ำ',
};

const STAT_ORDER = [
  'published_works', 'published_chapters', 'completed_works', 'followers', 'unique_readers',
  'unique_chapters', 'unique_works', 'creators_read',
];

function asRecord(v: unknown): Record<string, unknown> {
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
}

function asHex(v: unknown, fallback: string): string {
  const s = typeof v === 'string' ? v.trim() : '';
  return /^#[0-9a-f]{6}$/i.test(s) ? s : fallback;
}

export function formatMemberSince(value: unknown): string | null {
  const s = typeof value === 'string' ? value : '';
  const m = /^(\d{4})-(\d{2})$/.exec(s);
  if (!m) return null;
  try {
    const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, 1, 12));
    return `สมาชิกตั้งแต่ ${d.toLocaleDateString('th-TH', { month: 'long', year: 'numeric', timeZone: 'Asia/Bangkok' })}`;
  } catch {
    return `สมาชิกตั้งแต่ ${s}`;
  }
}

/** Map the server `preview` (render payload) to a drawable model. Only fields present are drawn. */
export function buildIdentityCardModel(
  preview: Record<string, unknown> | null | undefined,
  opts: {
    kind: IdentityCardKind;
    fallbackName?: string;
    frameUrl?: string | null;
    backgroundUrl?: string | null;
  },
): IdentityCardModel {
  const p = asRecord(preview);
  const ct = asRecord(p.card_template);
  const tpl = asRecord(p.template);
  const accent = asHex(asRecord(ct.color_theme).accent ?? asRecord(tpl.color_theme).accent, DEFAULT_ACCENT);
  const watermarkRaw = asRecord(ct.branding).watermark ?? asRecord(tpl.branding).watermark;
  const watermark = typeof watermarkRaw === 'string' && watermarkRaw.trim() ? watermarkRaw.trim().slice(0, 40) : DEFAULT_WATERMARK;

  const label = asRecord(p.identity_label);
  const statsRaw = asRecord(p.stats);
  const stats = Object.keys(statsRaw)
    .filter((k) => typeof statsRaw[k] === 'number' || typeof statsRaw[k] === 'string')
    .sort((a, b) => {
      const ia = STAT_ORDER.indexOf(a);
      const ib = STAT_ORDER.indexOf(b);
      return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
    })
    .map((k) => ({ key: k, label: IDENTITY_STAT_LABELS[k] ?? k, value: Number(statsRaw[k]) || 0 }));

  const cats = Array.isArray(p.top_categories) ? (p.top_categories as unknown[]) : [];
  const categories = cats
    .map((c) => {
      const r = asRecord(c);
      return String(r.name ?? r.slug ?? '').trim();
    })
    .filter(Boolean);

  const ach = Array.isArray(p.achievements) ? (p.achievements as unknown[]) : [];
  const achievements = ach.map((a) => String(asRecord(a).title ?? '').trim()).filter(Boolean);

  const nameRaw = typeof p.display_name === 'string' ? p.display_name.trim() : '';
  const avatar = typeof p.avatar_url === 'string' && p.avatar_url ? p.avatar_url : null;
  const bio = typeof p.bio === 'string' && p.bio.trim() ? p.bio.trim() : null;
  const labelName = typeof label.display_name === 'string' && label.display_name.trim() ? label.display_name.trim() : null;

  return {
    kind: opts.kind,
    displayName: nameRaw || opts.fallbackName || (opts.kind === 'creator' ? 'Creator' : 'Reader'),
    avatarUrl: avatar,
    bio,
    identityLabel: opts.kind === 'reader' ? labelName : null,
    memberSince: formatMemberSince(p.member_since),
    stats,
    categories,
    achievements,
    frameUrl: opts.frameUrl ?? null,
    backgroundUrl: opts.backgroundUrl ?? null,
    accent,
    watermark,
  };
}

/* ───────────────────────── colour / text helpers ───────────────────────── */

function hexToRgb(hex: string): [number, number, number] {
  const h = asHex(hex, DEFAULT_ACCENT).slice(1);
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}

function mix(a: string, b: string, t: number): string {
  const [ar, ag, ab] = hexToRgb(a);
  const [br, bg, bb] = hexToRgb(b);
  const f = (x: number, y: number) => Math.round(x + (y - x) * t);
  return `rgb(${f(ar, br)}, ${f(ag, bg)}, ${f(ab, bb)})`;
}

function rgba(hex: string, alpha: number): string {
  const [r, g, b] = hexToRgb(hex);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

const FALLBACK_HEAD = '"Prompt","Noto Sans Thai",system-ui,sans-serif';
const FALLBACK_BODY = '"Noto Sans Thai","Sarabun",system-ui,sans-serif';

function fontFamilies(): { head: string; body: string } {
  if (typeof document === 'undefined') return { head: FALLBACK_HEAD, body: FALLBACK_BODY };
  const cs = getComputedStyle(document.documentElement);
  return {
    head: cs.getPropertyValue('--font-head').trim() || FALLBACK_HEAD,
    body: cs.getPropertyValue('--font-body').trim() || FALLBACK_BODY,
  };
}

/** Make sure the Thai subsets of the already-registered web fonts are loaded before drawing. */
async function ensureFonts(model: IdentityCardModel, head: string, body: string): Promise<void> {
  if (typeof document === 'undefined' || !document.fonts) return;
  const sample = [
    model.displayName, model.bio, model.identityLabel, model.memberSince,
    ...model.stats.map((s) => s.label), ...model.categories, ...model.achievements,
    'ความสำเร็จเด่น หมวดที่ชอบ นักอ่าน นักสร้าง',
  ].filter(Boolean).join(' ').slice(0, 600);
  try {
    await document.fonts.ready;
    await Promise.all([
      document.fonts.load(`700 48px ${head}`, sample),
      document.fonts.load(`600 28px ${head}`, sample),
      document.fonts.load(`400 28px ${body}`, sample),
    ]);
  } catch {
    /* draw with whatever is available */
  }
}

function loadImage(url: string | null | undefined): Promise<HTMLImageElement | null> {
  if (!url) return Promise.resolve(null);
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    const timer = window.setTimeout(() => resolve(null), 8000);
    img.onload = () => { window.clearTimeout(timer); resolve(img); };
    img.onerror = () => { window.clearTimeout(timer); resolve(null); };
    img.src = url;
  });
}

type Ctx = CanvasRenderingContext2D;

function setFont(ctx: Ctx, weight: number, px: number, family: string) {
  ctx.font = `${weight} ${px}px ${family}`;
}

function segments(text: string): string[] {
  const Seg = (Intl as unknown as { Segmenter?: new (l: string, o: { granularity: string }) => { segment(s: string): Iterable<{ segment: string }> } }).Segmenter;
  if (Seg) {
    try {
      return Array.from(new Seg('th', { granularity: 'word' }).segment(text), (s) => s.segment);
    } catch { /* fall through */ }
  }
  return Array.from(text);
}

function wrapLines(ctx: Ctx, text: string, maxWidth: number, maxLines: number): string[] {
  const lines: string[] = [];
  let line = '';
  const push = (l: string) => { if (l.trim()) lines.push(l.trim()); };
  for (const tok of segments(text)) {
    const test = line + tok;
    if (ctx.measureText(test).width <= maxWidth) {
      line = test;
      continue;
    }
    push(line);
    line = tok.trimStart();
    if (ctx.measureText(line).width > maxWidth) {
      // single token wider than the box: break by characters
      let chunk = '';
      for (const ch of Array.from(line)) {
        if (ctx.measureText(chunk + ch).width > maxWidth) { push(chunk); chunk = ch; } else chunk += ch;
      }
      line = chunk;
    }
  }
  push(line);
  if (lines.length > maxLines) {
    const kept = lines.slice(0, maxLines);
    let last = kept[maxLines - 1];
    while (last.length > 1 && ctx.measureText(`${last}…`).width > maxWidth) last = last.slice(0, -1);
    kept[maxLines - 1] = `${last}…`;
    return kept;
  }
  return lines;
}

function fitText(ctx: Ctx, text: string, maxWidth: number, startPx: number, minPx: number, weight: number, family: string): { text: string; px: number } {
  let px = startPx;
  setFont(ctx, weight, px, family);
  while (px > minPx && ctx.measureText(text).width > maxWidth) {
    px -= 2;
    setFont(ctx, weight, px, family);
  }
  let out = text;
  if (ctx.measureText(out).width > maxWidth) {
    while (out.length > 1 && ctx.measureText(`${out}…`).width > maxWidth) out = out.slice(0, -1);
    out = `${out}…`;
  }
  return { text: out, px };
}

function roundRectPath(ctx: Ctx, x: number, y: number, w: number, h: number, r: number) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

function drawCover(ctx: Ctx, img: HTMLImageElement, x: number, y: number, w: number, h: number) {
  const ir = img.width / img.height;
  const br = w / h;
  let sw = img.width;
  let sh = img.height;
  let sx = 0;
  let sy = 0;
  if (ir > br) { sw = img.height * br; sx = (img.width - sw) / 2; } else { sh = img.width / br; sy = (img.height - sh) / 2; }
  ctx.drawImage(img, sx, sy, sw, sh, x, y, w, h);
}

/* ───────────────────────── drawing ───────────────────────── */

interface Palette { accent: string; accentSoft: string; text: string; muted: string }

function drawBackground(ctx: Ctx, W: number, H: number, model: IdentityCardModel, bg: HTMLImageElement | null) {
  const grad = ctx.createLinearGradient(0, 0, W * 0.6, H);
  grad.addColorStop(0, '#0b1033');
  grad.addColorStop(0.55, mix('#0b1033', model.accent, 0.35));
  grad.addColorStop(1, mix('#150f3d', model.accent, 0.6));
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H);

  if (bg) {
    ctx.save();
    drawCover(ctx, bg, 0, 0, W, H);
    const shade = ctx.createLinearGradient(0, 0, 0, H);
    shade.addColorStop(0, 'rgba(6, 8, 26, 0.45)');
    shade.addColorStop(1, 'rgba(6, 8, 26, 0.78)');
    ctx.fillStyle = shade;
    ctx.fillRect(0, 0, W, H);
    ctx.restore();
  }

  const glow = ctx.createRadialGradient(W * 0.85, H * 0.08, 0, W * 0.85, H * 0.08, Math.max(W, H) * 0.7);
  glow.addColorStop(0, rgba(model.accent, 0.42));
  glow.addColorStop(1, rgba(model.accent, 0));
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, W, H);
}

function drawAvatar(ctx: Ctx, cx: number, cy: number, d: number, model: IdentityCardModel, avatar: HTMLImageElement | null, frame: HTMLImageElement | null, pal: Palette, head: string) {
  const r = d / 2;
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, r + d * 0.035, 0, Math.PI * 2);
  ctx.fillStyle = rgba(model.accent, 0.55);
  ctx.fill();
  ctx.restore();

  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.clip();
  if (avatar) {
    drawCover(ctx, avatar, cx - r, cy - r, d, d);
  } else {
    const g = ctx.createLinearGradient(cx - r, cy - r, cx + r, cy + r);
    g.addColorStop(0, mix('#ffffff', model.accent, 0.35));
    g.addColorStop(1, mix('#0b1033', model.accent, 0.8));
    ctx.fillStyle = g;
    ctx.fillRect(cx - r, cy - r, d, d);
    ctx.fillStyle = pal.text;
    setFont(ctx, 700, d * 0.42, head);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(Array.from(model.displayName.trim())[0]?.toUpperCase() ?? '?', cx, cy + d * 0.02);
  }
  ctx.restore();

  if (frame) {
    const fs = d * 1.3;
    ctx.drawImage(frame, cx - fs / 2, cy - fs / 2, fs, fs);
  }
}

function drawPill(ctx: Ctx, text: string, x: number, y: number, h: number, px: number, family: string, pal: Palette, align: 'left' | 'center' | 'right' = 'left'): number {
  setFont(ctx, 600, px, family);
  const padX = h * 0.5;
  const w = ctx.measureText(text).width + padX * 2;
  const left = align === 'center' ? x - w / 2 : align === 'right' ? x - w : x;
  roundRectPath(ctx, left, y, w, h, h / 2);
  ctx.fillStyle = 'rgba(255,255,255,0.12)';
  ctx.fill();
  ctx.lineWidth = Math.max(1, h * 0.03);
  ctx.strokeStyle = rgba(pal.accent, 0.55);
  ctx.stroke();
  ctx.fillStyle = pal.text;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, left + padX, y + h / 2 + px * 0.04);
  return w;
}

/** Flow chips left→right with wrapping. Returns the y below the last drawn row. */
function drawChips(ctx: Ctx, items: string[], x: number, y: number, maxW: number, opts: { h: number; px: number; gap: number; maxRows: number; family: string; pal: Palette; bottomLimit: number }): number {
  let cx = x;
  let cy = y;
  let row = 1;
  let drawnAny = false;
  for (const raw of items) {
    setFont(ctx, 600, opts.px, opts.family);
    let label = raw;
    const maxChip = maxW - opts.h;
    while (label.length > 1 && ctx.measureText(label).width > maxChip) label = label.slice(0, -1);
    if (label !== raw) label = `${label}…`;
    const w = ctx.measureText(label).width + opts.h;
    if (cx > x && cx + w > x + maxW) {
      row += 1;
      cx = x;
      cy += opts.h + opts.gap;
    }
    if (row > opts.maxRows || cy + opts.h > opts.bottomLimit) break;
    drawPill(ctx, label, cx, cy, opts.h, opts.px, opts.family, opts.pal);
    cx += w + opts.gap;
    drawnAny = true;
  }
  return drawnAny ? cy + opts.h : y;
}

function drawStatsGrid(ctx: Ctx, stats: IdentityCardModel['stats'], x: number, y: number, maxW: number, cols: number, cellH: number, gap: number, u: number, head: string, body: string, pal: Palette, bottomLimit: number): number {
  if (!stats.length) return y;
  const cellW = (maxW - gap * (cols - 1)) / cols;
  let bottom = y;
  stats.forEach((s, i) => {
    const col = i % cols;
    const row = Math.floor(i / cols);
    const cx = x + col * (cellW + gap);
    const cy = y + row * (cellH + gap);
    if (cy + cellH > bottomLimit) return;
    roundRectPath(ctx, cx, cy, cellW, cellH, 22 * u);
    ctx.fillStyle = 'rgba(255,255,255,0.09)';
    ctx.fill();
    ctx.lineWidth = Math.max(1, 1.5 * u);
    ctx.strokeStyle = 'rgba(255,255,255,0.14)';
    ctx.stroke();
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = pal.text;
    const v = fitText(ctx, s.value.toLocaleString('th-TH'), cellW - 40 * u, 46 * u, 26 * u, 700, head);
    setFont(ctx, 700, v.px, head);
    ctx.fillText(v.text, cx + 22 * u, cy + cellH * 0.52);
    ctx.fillStyle = pal.muted;
    const l = fitText(ctx, s.label, cellW - 40 * u, 23 * u, 15 * u, 400, body);
    setFont(ctx, 400, l.px, body);
    ctx.fillText(l.text, cx + 22 * u, cy + cellH * 0.82);
    bottom = Math.max(bottom, cy + cellH);
  });
  return bottom;
}

function sectionLabel(ctx: Ctx, text: string, x: number, y: number, px: number, body: string, pal: Palette) {
  ctx.fillStyle = pal.muted;
  setFont(ctx, 400, px, body);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillText(text, x, y);
}

function drawFooter(ctx: Ctx, model: IdentityCardModel, x: number, y: number, align: CanvasTextAlign, u: number, head: string) {
  ctx.fillStyle = rgba('#ffffff', 0.55);
  setFont(ctx, 600, 22 * u, head);
  ctx.textAlign = align;
  ctx.textBaseline = 'alphabetic';
  ctx.fillText(model.watermark, x, y);
}

const KIND_TH: Record<IdentityCardKind, string> = { reader: 'นักอ่าน', creator: 'นักสร้าง' };

function drawWide(ctx: Ctx, W: number, H: number, model: IdentityCardModel, imgs: { avatar: HTMLImageElement | null; frame: HTMLImageElement | null }, head: string, body: string, pal: Palette) {
  const u = H / 630;
  const pad = 48 * u;
  const leftW = 380 * u;
  const cx = pad + leftW / 2;
  drawAvatar(ctx, cx, 270 * u, 210 * u, model, imgs.avatar, imgs.frame, pal, head);

  if (model.memberSince) {
    ctx.fillStyle = pal.muted;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    const t = fitText(ctx, model.memberSince, leftW - 20 * u, 22 * u, 14 * u, 400, body);
    setFont(ctx, 400, t.px, body);
    ctx.fillText(t.text, cx, 440 * u);
  }

  const x0 = pad + leftW + 24 * u;
  const rw = W - x0 - pad;
  const bottomLimit = H - 70 * u;

  // top row: kind pill
  drawPill(ctx, KIND_TH[model.kind], x0, pad - 4 * u, 38 * u, 22 * u, body, pal);

  const name = fitText(ctx, model.displayName, rw, 58 * u, 34 * u, 700, head);
  ctx.fillStyle = pal.text;
  setFont(ctx, 700, name.px, head);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  let y = 148 * u;
  ctx.fillText(name.text, x0, y);
  y += 14 * u;

  const sub = model.kind === 'reader' ? model.identityLabel : model.bio;
  if (sub) {
    ctx.fillStyle = mix('#ffffff', model.accent, 0.35);
    setFont(ctx, 400, 26 * u, body);
    const lines = wrapLines(ctx, sub, rw, 1);
    lines.forEach((ln, i) => ctx.fillText(ln, x0, y + 30 * u + i * 34 * u));
    y += 30 * u + lines.length * 34 * u;
  }
  y += 18 * u;

  const statsBottom = drawStatsGrid(ctx, model.stats.slice(0, 6), x0, y, rw, 3, 80 * u, 10 * u, u, head, body, pal, bottomLimit);
  if (statsBottom > y) y = statsBottom + 16 * u;

  if (model.categories.length && y + 66 * u < bottomLimit) {
    sectionLabel(ctx, model.kind === 'creator' ? 'หมวดที่เผยแพร่' : 'หมวดที่ชอบ', x0, y + 18 * u, 20 * u, body, pal);
    y = drawChips(ctx, model.categories.slice(0, 3), x0, y + 28 * u, rw, { h: 38 * u, px: 21 * u, gap: 10 * u, maxRows: 1, family: body, pal, bottomLimit }) + 14 * u;
  }
  if (model.achievements.length && y + 66 * u < bottomLimit + 20 * u) {
    sectionLabel(ctx, 'ความสำเร็จเด่น', x0, y + 18 * u, 20 * u, body, pal);
    drawChips(ctx, model.achievements.slice(0, 6), x0, y + 28 * u, rw, { h: 38 * u, px: 21 * u, gap: 10 * u, maxRows: 1, family: body, pal, bottomLimit: bottomLimit + 40 * u });
  }

  drawFooter(ctx, model, W - pad, H - 28 * u, 'right', u, head);
}

function drawTall(ctx: Ctx, W: number, H: number, model: IdentityCardModel, imgs: { avatar: HTMLImageElement | null; frame: HTMLImageElement | null }, head: string, body: string, pal: Palette) {
  const u = W / 1080;
  const story = H > W * 1.4;
  const pad = 72 * u;
  const cw = W - pad * 2;
  const bottomLimit = H - pad - 36 * u;

  // header row
  drawFooter(ctx, model, pad, pad + 14 * u, 'left', u, head);
  drawPill(ctx, KIND_TH[model.kind], W - pad, pad - 12 * u, 44 * u, 24 * u, body, pal, 'right');

  const d = (story ? 300 : 190) * u;
  let y = (story ? 330 : 128) * u;
  drawAvatar(ctx, W / 2, y + d / 2, d, model, imgs.avatar, imgs.frame, pal, head);
  y += d + (story ? 80 : 62) * u;

  const name = fitText(ctx, model.displayName, cw, (story ? 76 : 64) * u, 38 * u, 700, head);
  ctx.fillStyle = pal.text;
  setFont(ctx, 700, name.px, head);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.fillText(name.text, W / 2, y);
  y += 14 * u;

  const sub = model.kind === 'reader' ? model.identityLabel : model.bio;
  if (sub) {
    ctx.fillStyle = mix('#ffffff', model.accent, 0.35);
    setFont(ctx, 400, 30 * u, body);
    ctx.textAlign = 'center';
    const lines = wrapLines(ctx, sub, cw, model.kind === 'creator' ? (story ? 3 : 2) : 1);
    lines.forEach((ln, i) => ctx.fillText(ln, W / 2, y + 36 * u + i * 40 * u));
    y += 36 * u + lines.length * 40 * u;
  }
  if (model.memberSince) {
    ctx.fillStyle = pal.muted;
    setFont(ctx, 400, 24 * u, body);
    ctx.textAlign = 'center';
    ctx.fillText(model.memberSince, W / 2, y + 34 * u);
    y += 34 * u;
  }
  y += (story ? 56 : 30) * u;

  const cellH = (story ? 150 : 92) * u;
  const gap = (story ? 18 : 12) * u;
  const statsBottom = drawStatsGrid(ctx, model.stats.slice(0, 6), pad, y, cw, 2, cellH, gap, u, head, body, pal, bottomLimit);
  if (statsBottom > y) y = statsBottom + (story ? 44 : 26) * u;

  const chipH = (story ? 52 : 42) * u;
  const chipPx = (story ? 27 : 23) * u;
  if (model.categories.length && y + 90 * u < bottomLimit) {
    sectionLabel(ctx, model.kind === 'creator' ? 'หมวดที่เผยแพร่' : 'หมวดที่ชอบ', pad, y + 20 * u, 22 * u, body, pal);
    y = drawChips(ctx, model.categories.slice(0, 3), pad, y + 32 * u, cw, { h: chipH, px: chipPx, gap: 12 * u, maxRows: story ? 2 : 1, family: body, pal, bottomLimit }) + (story ? 40 : 22) * u;
  }
  if (model.achievements.length && y + 90 * u < bottomLimit) {
    sectionLabel(ctx, 'ความสำเร็จเด่น', pad, y + 20 * u, 22 * u, body, pal);
    drawChips(ctx, model.achievements.slice(0, 6), pad, y + 32 * u, cw, { h: chipH, px: chipPx, gap: 12 * u, maxRows: story ? 4 : 2, family: body, pal, bottomLimit });
  }

  ctx.fillStyle = 'rgba(255,255,255,0.4)';
  setFont(ctx, 400, 20 * u, body);
  ctx.textAlign = 'center';
  ctx.fillText('แสดงเฉพาะข้อมูลที่เจ้าของเลือกเปิดเผย', W / 2, H - pad + 6 * u);
}

/** Draw the card onto `canvas` (resizes it to `size`). Safe to call repeatedly. */
export async function renderIdentityCard(
  canvas: HTMLCanvasElement,
  model: IdentityCardModel,
  size: IdentityExportSize,
  /** Return true to abandon this render (a newer one superseded it) before touching the canvas. */
  isStale?: () => boolean,
): Promise<void> {
  const { head, body } = fontFamilies();
  const [, avatar, frame, bg] = await Promise.all([
    ensureFonts(model, head, body),
    loadImage(model.avatarUrl),
    loadImage(model.frameUrl),
    loadImage(model.backgroundUrl),
  ]);
  if (isStale?.()) return;
  const W = size.width;
  const H = size.height;
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('CANVAS_UNAVAILABLE');
  ctx.clearRect(0, 0, W, H);

  const pal: Palette = {
    accent: model.accent,
    accentSoft: mix('#ffffff', model.accent, 0.35),
    text: '#ffffff',
    muted: 'rgba(255,255,255,0.7)',
  };
  drawBackground(ctx, W, H, model, bg);
  if (W / H >= 1.4) drawWide(ctx, W, H, model, { avatar, frame }, head, body, pal);
  else drawTall(ctx, W, H, model, { avatar, frame }, head, body, pal);
}

/** PNG (primary export). Rejects with a SecurityError-like error if the canvas was tainted. */
export async function exportIdentityCardPng(model: IdentityCardModel, size: IdentityExportSize): Promise<Blob> {
  const canvas = document.createElement('canvas');
  await renderIdentityCard(canvas, model, size);
  return new Promise<Blob>((resolve, reject) => {
    try {
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('PNG_EXPORT_FAILED'))), 'image/png');
    } catch (err) {
      reject(err instanceof Error ? err : new Error('PNG_EXPORT_FAILED'));
    }
  });
}

/* ───────────────────────── SVG (extra fallback only) ───────────────────────── */

function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function clip(s: string, n: number): string {
  const a = Array.from(s);
  return a.length > n ? `${a.slice(0, n - 1).join('')}…` : s;
}

/**
 * Plain SVG (no foreignObject, no external images) — only used when PNG export is unavailable.
 * Text is not wrapped; long strings are truncated. Fonts depend on the viewer.
 */
export function exportIdentityCardSvg(model: IdentityCardModel, size: IdentityExportSize): Blob {
  const { width: W, height: H } = size;
  const wide = W / H >= 1.4;
  const u = wide ? H / 630 : W / 1080;
  const fam = esc(FALLBACK_HEAD);
  const a = model.accent;
  const parts: string[] = [];
  parts.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="${fam}">`);
  parts.push(`<defs><linearGradient id="g" x1="0" y1="0" x2="0.6" y2="1"><stop offset="0" stop-color="#0b1033"/><stop offset="1" stop-color="${mix('#150f3d', a, 0.6)}"/></linearGradient></defs>`);
  parts.push(`<rect width="${W}" height="${H}" fill="url(#g)"/>`);
  const x = wide ? 460 * u : W / 2;
  const anchor = wide ? 'start' : 'middle';
  let y = wide ? 150 * u : 340 * u;
  parts.push(`<circle cx="${wide ? 240 * u : W / 2}" cy="${wide ? 270 * u : 200 * u}" r="${(wide ? 105 : 95) * u}" fill="${rgba(a, 0.6)}"/>`);
  parts.push(`<text x="${x}" y="${y}" fill="#fff" font-size="${58 * u}" font-weight="700" text-anchor="${anchor}">${esc(clip(model.displayName, 22))}</text>`);
  y += 44 * u;
  const sub = model.kind === 'reader' ? model.identityLabel : model.bio;
  if (sub) {
    parts.push(`<text x="${x}" y="${y}" fill="#d9d4ff" font-size="${28 * u}" text-anchor="${anchor}">${esc(clip(sub, 40))}</text>`);
    y += 44 * u;
  }
  if (model.memberSince) {
    parts.push(`<text x="${x}" y="${y}" fill="rgba(255,255,255,.7)" font-size="${24 * u}" text-anchor="${anchor}">${esc(model.memberSince)}</text>`);
    y += 50 * u;
  }
  for (const s of model.stats.slice(0, 6)) {
    parts.push(`<text x="${x}" y="${y}" fill="#fff" font-size="${28 * u}" text-anchor="${anchor}">${esc(`${s.label}: ${s.value.toLocaleString('th-TH')}`)}</text>`);
    y += 38 * u;
  }
  if (model.categories.length) {
    y += 14 * u;
    parts.push(`<text x="${x}" y="${y}" fill="rgba(255,255,255,.85)" font-size="${24 * u}" text-anchor="${anchor}">${esc(clip(model.categories.join(' · '), 48))}</text>`);
    y += 40 * u;
  }
  if (model.achievements.length) {
    parts.push(`<text x="${x}" y="${y}" fill="rgba(255,255,255,.85)" font-size="${24 * u}" text-anchor="${anchor}">${esc(clip(model.achievements.join(' · '), 48))}</text>`);
  }
  parts.push(`<text x="${wide ? W - 48 * u : W / 2}" y="${H - 32 * u}" fill="rgba(255,255,255,.55)" font-size="${22 * u}" text-anchor="${wide ? 'end' : 'middle'}">${esc(model.watermark)}</text>`);
  parts.push('</svg>');
  return new Blob([parts.join('')], { type: 'image/svg+xml;charset=utf-8' });
}

export function identityExportFilename(model: IdentityCardModel, size: IdentityExportSize, ext: 'png' | 'svg'): string {
  return `twilight-identity-${model.kind}-${size.width}x${size.height}.${ext}`;
}

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 2000);
}
