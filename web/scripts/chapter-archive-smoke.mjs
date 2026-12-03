/**
 * Smoke: magic-byte sniff + ZIP-mislabeled-as-.rar fallback.
 * Run: node scripts/chapter-archive-smoke.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

// Minimal harness without Vite: test sniff + zip extract path via fflate directly,
// and confirm a real RAR still sniffs as rar.
import { unzipSync } from 'fflate';

function sniff(buf) {
  if (buf.length >= 2 && buf[0] === 0x50 && buf[1] === 0x4b) return 'zip';
  if (
    buf.length >= 6
    && buf[0] === 0x52 && buf[1] === 0x61 && buf[2] === 0x72 && buf[3] === 0x21
    && buf[4] === 0x1a && buf[5] === 0x07
  ) return 'rar';
  return null;
}

const tmp = process.env.TEMP || '/tmp';
const zipPath = path.join(tmp, 'rar-test/pages.zip');
const rarFixture = path.join(tmp, 'rar-test/repo/node-unrar.js-2.0.2/testFiles/FolderTest.rar');
const mislabeled = path.join(tmp, 'rar-test/pages-as.rar');

if (!fs.existsSync(zipPath)) throw new Error(`missing ${zipPath}`);
fs.copyFileSync(zipPath, mislabeled);

const zipBuf = new Uint8Array(fs.readFileSync(zipPath));
const misBuf = new Uint8Array(fs.readFileSync(mislabeled));
const rarBuf = fs.existsSync(rarFixture) ? new Uint8Array(fs.readFileSync(rarFixture)) : null;

console.log('zip sniff', sniff(zipBuf));
console.log('mislabeled .rar sniff', sniff(misBuf));
if (rarBuf) console.log('FolderTest.rar sniff', sniff(rarBuf));

if (sniff(misBuf) !== 'zip') throw new Error('expected mislabeled rar to sniff as zip');
const entries = unzipSync(misBuf);
const names = Object.keys(entries).filter((n) => /\.(png|jpe?g)$/i.test(n));
console.log('images in mislabeled', names);
if (!names.length) throw new Error('expected images in pages zip');
console.log('OK', pathToFileURL(import.meta.url).href);
