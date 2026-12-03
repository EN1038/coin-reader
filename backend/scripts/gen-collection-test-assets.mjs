/**
 * Generate transparent profile-frame PNG and background PNG for Twilight Collection tests.
 * Pure Node (zlib) — no sharp/canvas dependency.
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import crc32 from 'node:zlib'; // fallback if no crc — implement below

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const outDir = path.resolve(__dirname, '../../docs/twilight-phase1-assets');
fs.mkdirSync(outDir, { recursive: true });

function crc32buf(buf) {
  let c = ~0;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return ~c >>> 0;
}

function chunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const crcBuf = Buffer.alloc(4);
  const crc = crc32buf(Buffer.concat([typeBuf, data]));
  crcBuf.writeUInt32BE(crc, 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function encodePngRGBA(width, height, rgba) {
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) {
    const rowStart = y * (width * 4 + 1);
    raw[rowStart] = 0; // filter none
    rgba.copy(raw, rowStart + 1, y * width * 4, (y + 1) * width * 4);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  const compressed = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', compressed),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

function makeFrame(size = 512, thickness = 28) {
  const rgba = Buffer.alloc(size * size * 4); // transparent
  const gold = [212, 175, 55, 255];
  const accent = [255, 230, 140, 230];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const edge = x < thickness || y < thickness || x >= size - thickness || y >= size - thickness;
      const corner = (x < thickness * 2 || x >= size - thickness * 2) && (y < thickness * 2 || y >= size - thickness * 2);
      const i = (y * size + x) * 4;
      if (edge) {
        const c = corner ? accent : gold;
        rgba[i] = c[0]; rgba[i + 1] = c[1]; rgba[i + 2] = c[2]; rgba[i + 3] = c[3];
      }
      // inner highlight ring
      const inner = thickness + 4;
      const ring = (x === inner || y === inner || x === size - inner - 1 || y === size - inner - 1)
        && x >= thickness && x < size - thickness && y >= thickness && y < size - thickness;
      if (ring) {
        rgba[i] = 255; rgba[i + 1] = 248; rgba[i + 2] = 220; rgba[i + 3] = 200;
      }
    }
  }
  return encodePngRGBA(size, size, rgba);
}

function makeBackground(w = 1280, h = 720) {
  const rgba = Buffer.alloc(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const t = x / (w - 1);
      const u = y / (h - 1);
      const r = Math.round(28 + t * 70 + u * 20);
      const g = Math.round(48 + (1 - t) * 90 + u * 30);
      const b = Math.round(96 + t * 100 + (1 - u) * 40);
      const i = (y * w + x) * 4;
      rgba[i] = r; rgba[i + 1] = g; rgba[i + 2] = b; rgba[i + 3] = 255;
      // soft vignette
      const cx = (x - w / 2) / (w / 2);
      const cy = (y - h / 2) / (h / 2);
      const v = Math.min(1, Math.sqrt(cx * cx + cy * cy));
      if (v > 0.55) {
        const dark = (v - 0.55) / 0.45;
        rgba[i] = Math.round(rgba[i] * (1 - dark * 0.45));
        rgba[i + 1] = Math.round(rgba[i + 1] * (1 - dark * 0.45));
        rgba[i + 2] = Math.round(rgba[i + 2] * (1 - dark * 0.45));
      }
    }
  }
  return encodePngRGBA(w, h, rgba);
}

function makeThumb(srcW, srcH, rgbaSrc, edge = 256) {
  // nearest-neighbor downsample of RGBA buffer
  const out = Buffer.alloc(edge * edge * 4);
  for (let y = 0; y < edge; y++) {
    for (let x = 0; x < edge; x++) {
      const sx = Math.min(srcW - 1, Math.floor((x / edge) * srcW));
      const sy = Math.min(srcH - 1, Math.floor((y / edge) * srcH));
      const si = (sy * srcW + sx) * 4;
      const di = (y * edge + x) * 4;
      out[di] = rgbaSrc[si];
      out[di + 1] = rgbaSrc[si + 1];
      out[di + 2] = rgbaSrc[si + 2];
      out[di + 3] = rgbaSrc[si + 3];
    }
  }
  return encodePngRGBA(edge, edge, out);
}

const framePath = path.join(outDir, 'test-profile-frame.png');
const bgPath = path.join(outDir, 'test-profile-background.png');
const frameThumbPath = path.join(outDir, 'test-profile-frame-thumb.png');
const bgThumbPath = path.join(outDir, 'test-profile-background-thumb.png');

const framePng = makeFrame(512, 28);
const bgPng = makeBackground(1280, 720);

// For thumbs, regenerate pixel buffers cheaply via decode is hard — just make smaller dedicated assets
const frameThumb = makeFrame(256, 16);
const bgThumb = makeBackground(256, 256);

fs.writeFileSync(framePath, framePng);
fs.writeFileSync(bgPath, bgPng);
fs.writeFileSync(frameThumbPath, frameThumb);
fs.writeFileSync(bgThumbPath, bgThumb);

console.log(JSON.stringify({
  outDir,
  files: {
    frame: { path: framePath, bytes: framePng.length },
    background: { path: bgPath, bytes: bgPng.length },
    frameThumb: { path: frameThumbPath, bytes: frameThumb.length },
    bgThumb: { path: bgThumbPath, bytes: bgThumb.length },
  },
}, null, 2));

// silence unused
void makeThumb;
void crc32;
