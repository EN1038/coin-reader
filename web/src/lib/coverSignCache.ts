/** Reuse cover signed URLs so Smart CDN can HIT (each new token is a new cache key). */

export type CoverSignEntry = { url: string; expiresAt: number };

export const COVER_SIGN_STORAGE_KEY = 'cover-sign:v1';
/** Re-sign when fewer than this many ms remain. */
export const COVER_SIGN_MIN_REMAINING_MS = 10 * 60 * 1000;

const memory = new Map<string, CoverSignEntry>();
const inflight = new Map<string, Promise<Map<string, string>>>();

function storageGet(): Map<string, CoverSignEntry> {
  try {
    const raw = sessionStorage.getItem(COVER_SIGN_STORAGE_KEY);
    if (!raw) return new Map();
    const parsed = JSON.parse(raw) as Record<string, CoverSignEntry>;
    return new Map(Object.entries(parsed).filter(([, v]) => v?.url && typeof v.expiresAt === 'number'));
  } catch {
    return new Map();
  }
}

function storageSet(entries: Map<string, CoverSignEntry>) {
  try {
    const obj: Record<string, CoverSignEntry> = {};
    for (const [path, entry] of entries) obj[path] = entry;
    sessionStorage.setItem(COVER_SIGN_STORAGE_KEY, JSON.stringify(obj));
  } catch {
    /* private mode / quota — memory-only is fine */
  }
}

export function readCoverSignCache(now = Date.now()): Map<string, CoverSignEntry> {
  const fromStorage = storageGet();
  for (const [path, entry] of fromStorage) {
    if (!memory.has(path)) memory.set(path, entry);
  }
  const usable = new Map<string, CoverSignEntry>();
  for (const [path, entry] of memory) {
    if (entry.expiresAt - now > COVER_SIGN_MIN_REMAINING_MS) usable.set(path, entry);
  }
  return usable;
}

export function writeCoverSignCache(entries: Iterable<[string, CoverSignEntry]>, now = Date.now()) {
  for (const [path, entry] of entries) memory.set(path, entry);
  // Drop expired from storage snapshot
  const next = new Map<string, CoverSignEntry>();
  for (const [path, entry] of memory) {
    if (entry.expiresAt > now) next.set(path, entry);
  }
  memory.clear();
  for (const [path, entry] of next) memory.set(path, entry);
  storageSet(next);
}

export function coverSignInflightKey(paths: string[]): string {
  return [...new Set(paths.map((p) => p.trim()).filter(Boolean))].sort().join('\0');
}

export function getCoverSignInflight(key: string): Promise<Map<string, string>> | undefined {
  return inflight.get(key);
}

export function setCoverSignInflight(key: string, promise: Promise<Map<string, string>>) {
  inflight.set(key, promise);
  void promise.finally(() => {
    if (inflight.get(key) === promise) inflight.delete(key);
  });
}

/** Test helper — clear process-local state. */
export function resetCoverSignCacheForTests() {
  memory.clear();
  inflight.clear();
  try {
    sessionStorage.removeItem(COVER_SIGN_STORAGE_KEY);
  } catch {
    /* ignore */
  }
}
