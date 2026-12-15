import { unzipSync } from 'fflate';
import { optimizeImageFile } from './optimizeImage';

const IMAGE_EXT = /\.(jpe?g|png|webp|gif)$/i;
const ARCHIVE_ACCEPT =
  '.zip,.rar,.cbr,application/zip,application/x-zip-compressed,application/vnd.rar,application/x-rar-compressed,application/x-rar';

/** Shared accept= for archive file inputs */
export const CHAPTER_ARCHIVE_ACCEPT = ARCHIVE_ACCEPT;

/** Natural sort: page-2 before page-10 */
export function naturalCompare(a: string, b: string): number {
  return a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
}

export function isImageFileName(name: string): boolean {
  const base = name.split('/').pop() || name;
  return IMAGE_EXT.test(base) && !name.includes('__MACOSX') && !base.startsWith('.') && !name.includes('/.');
}

export function isZipArchive(file: File): boolean {
  const n = file.name.toLowerCase();
  return (
    n.endsWith('.zip')
    || file.type === 'application/zip'
    || file.type === 'application/x-zip-compressed'
  );
}

export function isRarArchive(file: File): boolean {
  const n = file.name.toLowerCase();
  return (
    n.endsWith('.rar')
    || n.endsWith('.cbr')
    || file.type === 'application/vnd.rar'
    || file.type === 'application/x-rar-compressed'
    || file.type === 'application/x-rar'
  );
}

export function isChapterArchive(file: File): boolean {
  return isZipArchive(file) || isRarArchive(file);
}

function mimeForName(base: string): string {
  const lower = base.toLowerCase();
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.gif')) return 'image/gif';
  return 'image/jpeg';
}

function fileFromEntry(path: string, data: Uint8Array): File {
  const base = path.split('/').pop() || path;
  const copy = new Uint8Array(data.byteLength);
  copy.set(data);
  return new File([copy], base, { type: mimeForName(base) });
}

function normalizeArchivePath(raw: string): string {
  return raw.replace(/\\/g, '/').replace(/^\.\//, '');
}

/** Strip a single shared root folder (common when packing a directory). */
function stripSharedRoot(paths: string[]): string[] {
  if (paths.length < 1) return paths;
  const firstParts = paths[0].split('/');
  if (firstParts.length < 2) return paths;
  const root = firstParts[0];
  if (!root || !paths.every((p) => p === root || p.startsWith(`${root}/`))) return paths;
  return paths.map((p) => (p.startsWith(`${root}/`) ? p.slice(root.length + 1) : ''));
}

export type ZipChapterGroup = {
  /** Folder key (empty = images at archive root) */
  key: string;
  folderName: string;
  title: string;
  numberHint: number | null;
  files: File[];
};

function titleFromFolder(folder: string): { title: string; numberHint: number | null } {
  const name = folder.trim() || 'ตอน';
  const m = name.match(/(\d+)/);
  return { title: name, numberHint: m ? Number(m[1]) : null };
}

function archiveKindLabel(kind: 'zip' | 'rar'): string {
  return kind === 'rar' ? 'RAR' : 'ZIP';
}

function archiveBaseName(file: File): string {
  return file.name.replace(/\.(zip|rar|cbr)$/i, '') || 'ตอน';
}

/** Detect real format from magic bytes (extension alone is unreliable). */
export async function sniffArchiveKind(file: File): Promise<'zip' | 'rar' | null> {
  const buf = new Uint8Array(await file.slice(0, 8).arrayBuffer());
  if (buf.length >= 2 && buf[0] === 0x50 && buf[1] === 0x4b) return 'zip'; // PK..
  // RAR4 / RAR5 signature: "Rar!\x1A\x07" (+ \x00 or \x01)
  if (
    buf.length >= 6
    && buf[0] === 0x52 && buf[1] === 0x61 && buf[2] === 0x72 && buf[3] === 0x21
    && buf[4] === 0x1a && buf[5] === 0x07
  ) {
    return 'rar';
  }
  return null;
}

async function resolveArchiveKind(file: File): Promise<'zip' | 'rar'> {
  const sniffed = await sniffArchiveKind(file);
  if (sniffed) return sniffed;
  if (isZipArchive(file)) return 'zip';
  if (isRarArchive(file)) return 'rar';
  throw new Error('รองรับเฉพาะไฟล์ .zip หรือ .rar');
}

async function entriesFromZip(file: File): Promise<Record<string, Uint8Array>> {
  const buf = new Uint8Array(await file.arrayBuffer());
  try {
    return unzipSync(buf) as Record<string, Uint8Array>;
  } catch {
    throw new Error('อ่าน ZIP ไม่สำเร็จ — ไฟล์อาจเสียหรือไม่ใช่ ZIP');
  }
}

let unrarWasmPromise: Promise<ArrayBuffer> | null = null;

function isWasmBinary(buf: ArrayBuffer): boolean {
  if (buf.byteLength < 4) return false;
  const head = new Uint8Array(buf, 0, 4);
  // \0asm
  return head[0] === 0x00 && head[1] === 0x61 && head[2] === 0x73 && head[3] === 0x6d;
}

function loadUnrarWasm(): Promise<ArrayBuffer> {
  if (!unrarWasmPromise) {
    unrarWasmPromise = import('node-unrar-js/esm/js/unrar.wasm?url')
      .then((mod) => {
        const url = typeof mod.default === 'string' ? mod.default : String(mod.default ?? '');
        if (!url) throw new Error('โหลดตัวถอด RAR ไม่สำเร็จ');
        return fetch(url);
      })
      .then((res) => {
        if (!res.ok) throw new Error('โหลดตัวถอด RAR ไม่สำเร็จ');
        return res.arrayBuffer();
      })
      .then((buf) => {
        if (!isWasmBinary(buf)) {
          throw new Error('โหลดตัวถอด RAR ไม่สำเร็จ (ไฟล์ wasm ไม่ถูกต้อง)');
        }
        return buf;
      })
      .catch((err) => {
        unrarWasmPromise = null;
        throw err;
      });
  }
  return unrarWasmPromise;
}

function rarFailMessage(err: unknown): string {
  const reason = err && typeof err === 'object' && 'reason' in err
    ? String((err as { reason?: string }).reason)
    : '';
  switch (reason) {
    case 'ERAR_MISSING_PASSWORD':
    case 'ERAR_BAD_PASSWORD':
      return 'ไฟล์ RAR มีรหัสผ่าน — กรุณาเอา password ออกก่อนอัปโหลด';
    case 'ERAR_BAD_ARCHIVE':
    case 'ERAR_UNKNOWN_FORMAT':
      return 'ไฟล์นี้ไม่ใช่ RAR ที่อ่านได้ — ลองบันทึกใหม่เป็น .zip หรือ .rar แบบไม่มีรหัสผ่าน';
    case 'ERAR_BAD_DATA':
    case 'ERAR_EREAD':
      return 'อ่าน RAR ไม่สำเร็จ — ไฟล์อาจเสีย หรือเป็น ZIP ที่เปลี่ยนนามสกุลเป็น .rar (ลองเซฟเป็น .zip จริง)';
    case 'ERAR_NO_MEMORY':
      return 'ไฟล์ RAR ใหญ่เกินไปสำหรับเบราว์เซอร์ — ลองแยกเป็นหลายไฟล์หรือใช้ ZIP';
    default:
      break;
  }
  if (err instanceof Error && err.message && !/^ERAR_/.test(err.message)) {
    // Prefer our Thai loaders / known messages; pass through short Thai already.
    if (/[\u0E00-\u0E7F]/.test(err.message)) return err.message;
  }
  return 'อ่าน RAR ไม่สำเร็จ — ลองเซฟเป็น ZIP แล้วอัปโหลดอีกครั้ง';
}

async function entriesFromRar(file: File): Promise<Record<string, Uint8Array>> {
  // Browser ESM build only — avoids Node `fs` entry of node-unrar-js.
  const [{ createExtractorFromData }, wasmBinary] = await Promise.all([
    import('node-unrar-js/esm/index.esm.js'),
    loadUnrarWasm(),
  ]);
  // Copy into a fresh ArrayBuffer; some browsers detach the original File buffer.
  const src = new Uint8Array(await file.arrayBuffer());
  const data = src.buffer.slice(src.byteOffset, src.byteOffset + src.byteLength);

  let extractor;
  try {
    extractor = await createExtractorFromData({ data, wasmBinary });
  } catch (err) {
    throw new Error(rarFailMessage(err));
  }

  try {
    // Must exhaust iterators or the C++ extractor leaks (node-unrar-js docs).
    const listed = [...extractor.getFileList().fileHeaders];
    void listed;
    const extracted = extractor.extract();
    const out: Record<string, Uint8Array> = {};
    for (const item of extracted.files) {
      if (item.fileHeader.flags.directory || !item.extraction) continue;
      out[item.fileHeader.name] = item.extraction;
    }
    return out;
  } catch (err) {
    throw new Error(rarFailMessage(err));
  }
}

async function entriesFromArchive(file: File): Promise<{ kind: 'zip' | 'rar'; entries: Record<string, Uint8Array> }> {
  const kind = await resolveArchiveKind(file);
  if (kind === 'zip') {
    return { kind, entries: await entriesFromZip(file) };
  }

  try {
    return { kind: 'rar', entries: await entriesFromRar(file) };
  } catch (rarErr) {
    // Common: ZIP content saved with a .rar extension — try ZIP before surfacing RAR error.
    try {
      return { kind: 'zip', entries: await entriesFromZip(file) };
    } catch {
      throw rarErr;
    }
  }
}

/**
 * Group archive images by top-level folder.
 * - Flat images → one chapter (key '')
 * - `ตอนที่ 1/*.jpg`, `ตอนที่ 2/*.jpg` → one chapter per folder
 */
export async function chaptersFromZip(file: File): Promise<ZipChapterGroup[]> {
  return chaptersFromArchive(file);
}

export async function chaptersFromArchive(file: File): Promise<ZipChapterGroup[]> {
  const { kind, entries } = await entriesFromArchive(file);
  const label = archiveKindLabel(kind);
  const imageEntries: { orig: string; norm: string }[] = [];
  for (const orig of Object.keys(entries)) {
    const norm = normalizeArchivePath(orig);
    if (!norm || norm.endsWith('/') || !isImageFileName(norm)) continue;
    imageEntries.push({ orig, norm });
  }

  if (!imageEntries.length) throw new Error(`ไม่พบไฟล์ภาพใน ${label}`);

  const stripped = stripSharedRoot(imageEntries.map((e) => e.norm));
  const pairs = imageEntries
    .map((e, i) => ({ orig: e.orig, rel: stripped[i] }))
    .filter((p) => Boolean(p.rel));

  const groups = new Map<string, { orig: string; rel: string }[]>();
  for (const pair of pairs) {
    const parts = pair.rel.split('/');
    const folder = parts.length > 1 ? parts[0] : '';
    const list = groups.get(folder) ?? [];
    list.push(pair);
    groups.set(folder, list);
  }

  const out: ZipChapterGroup[] = [];
  const keys = [...groups.keys()].sort(naturalCompare);
  for (const key of keys) {
    const rels = (groups.get(key) ?? []).sort((a, b) => naturalCompare(a.rel, b.rel));
    const files = rels.map((row) => fileFromEntry(row.rel, entries[row.orig]));
    if (!files.length) continue;
    const folderName = key || archiveBaseName(file);
    const { title, numberHint } = key
      ? titleFromFolder(key)
      : { title: folderName, numberHint: null };
    out.push({ key, folderName, title, numberHint, files });
  }

  if (!out.length) throw new Error(`ไม่พบไฟล์ภาพใน ${label}`);
  return out;
}

export async function filesFromZip(file: File): Promise<File[]> {
  const groups = await chaptersFromArchive(file);
  return groups.flatMap((g) => g.files).sort((a, b) => naturalCompare(a.name, b.name));
}

export async function collectChapterImages(files: FileList | File[]): Promise<File[]> {
  const list = Array.from(files);
  const out: File[] = [];
  for (const f of list) {
    if (isChapterArchive(f)) {
      out.push(...await filesFromZip(f));
    } else if (f.type.startsWith('image/') || isImageFileName(f.name)) {
      out.push(f);
    }
  }
  return out.sort((a, b) => naturalCompare(a.name, b.name));
}

export type PreparedPage = {
  blob: Blob;
  previewUrl: string;
  name: string;
  width: number;
  height: number;
  /** Original pick — kept so the bleed-trim toggle can re-encode without re-picking files */
  sourceFile: File;
};

export type PrepareChapterPagesOptions = {
  /** Default false — keep full page; creator can opt in to strip white PDF gutters */
  trimBleed?: boolean;
  /** When true, skip duplicate name/content checks (re-encode after toggle) */
  allowDuplicates?: boolean;
};

const MAX_UPLOAD_BYTES = 25 * 1024 * 1024;
const WARN_NARROW = 600;

async function contentFingerprint(file: File): Promise<string> {
  const slice = await file.slice(0, Math.min(file.size, 64 * 1024)).arrayBuffer();
  const bytes = new Uint8Array(slice);
  let h = file.size >>> 0;
  for (let i = 0; i < bytes.length; i += 1) h = (Math.imul(31, h) + bytes[i]) >>> 0;
  return `${h.toString(16)}:${file.size}`;
}

export async function prepareChapterPages(
  files: File[],
  onProgress?: (done: number, total: number, name: string) => void,
  options: PrepareChapterPagesOptions = {},
): Promise<PreparedPage[]> {
  const trimBleed = Boolean(options.trimBleed);
  const allowDuplicates = Boolean(options.allowDuplicates);
  const prepared: PreparedPage[] = [];
  const seenName = new Set<string>();
  const seenHash = new Set<string>();

  for (let i = 0; i < files.length; i += 1) {
    const file = files[i];
    onProgress?.(i, files.length, file.name);

    if (!file.type.startsWith('image/') && !isImageFileName(file.name)) {
      throw new Error(`ชนิดไฟล์ไม่รองรับ: ${file.name}`);
    }
    if (file.size <= 0) throw new Error(`ไฟล์เสียหรือว่าง: ${file.name}`);
    if (file.size > MAX_UPLOAD_BYTES) {
      throw new Error(`ไฟล์ใหญ่เกิน 25MB: ${file.name}`);
    }

    if (!allowDuplicates) {
      const nameKey = `${file.name}:${file.size}`;
      if (seenName.has(nameKey)) throw new Error(`พบไฟล์ซ้ำ: ${file.name}`);
      seenName.add(nameKey);

      const hash = await contentFingerprint(file);
      if (seenHash.has(hash)) throw new Error(`พบภาพซ้ำ (เนื้อหาเหมือนกัน): ${file.name}`);
      seenHash.add(hash);
    }

    let out;
    try {
      out = await optimizeImageFile(file, {
        maxEdge: 2400,
        maxBytes: 1_400_000,
        quality: 0.82,
        trimBleed,
      });
    } catch {
      throw new Error(`อ่าน/แปลงรูปไม่ได้ (อาจเสียหาย): ${file.name}`);
    }
    if (!out.width || !out.height) {
      throw new Error(`อ่านขนาดรูปไม่ได้: ${file.name}`);
    }
    if (out.width < WARN_NARROW && out.height < WARN_NARROW) {
      console.warn(`[chapterUpload] รูปเล็กผิดปกติ: ${file.name} ${out.width}x${out.height}`);
    }
    prepared.push({
      blob: out.blob,
      previewUrl: out.dataUrl,
      name: file.name,
      width: out.width,
      height: out.height,
      sourceFile: file,
    });
  }
  onProgress?.(files.length, files.length, '');
  return prepared;
}
