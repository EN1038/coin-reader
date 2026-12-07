// web/src/lib/errors/report.ts
import type { AppError } from './AppError.ts';

/** แยกจาก supabase-js เพื่อทดสอบง่าย: ส่ง `(fn, args) => client.rpc(fn, args)` เข้ามา */
export type RpcFn = (fn: string, args: Record<string, unknown>) => PromiseLike<{ error: unknown }>;

/** ตัดข้อมูลอ่อนไหวก่อนเก็บ log: อีเมล, JWT, เลข 13 หลัก, หมายเลขบัญชี/โทรศัพท์, คีย์ payment/Supabase */
export function scrub(s: string): string {
  return s
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, '[email]')
    .replace(/eyJ[\w-]+\.[\w-]+\.[\w-]+/g, '[jwt]')
    .replace(/\b(?:sk|pk|skey|pkey|sb_secret|sb_publishable)_[\w-]+/gi, '[key]')
    .replace(/\b\d{9,}\b/g, '[num]')
    .replace(/\s+/g, ' ')
    .slice(0, 300);
}

export interface ReporterOptions {
  rpc: RpcFn;
  route: () => string;          // เช่น () => location.pathname  (ไม่รวม query/hash)
  appVersion: string;
  /** dedupe หน้าต่างเวลา (ms) ต่อ code+scope — กัน log ท่วมเวลา error วนซ้ำ */
  dedupeMs?: number;
  /** เพดานต่อ session ต่อนาที (ฝั่ง DB มี rate limit ซ้ำอีกชั้น) */
  maxPerMinute?: number;
  now?: () => number;
}

export function createErrorReporter(opts: ReporterOptions): (e: AppError) => void {
  const now = opts.now ?? Date.now;
  const dedupeMs = opts.dedupeMs ?? 30_000;
  const maxPerMinute = opts.maxPerMinute ?? 10;
  const last = new Map<string, number>();
  let windowStart = now();
  let sent = 0;
  return (e) => {
    const t = now();
    if (t - windowStart > 60_000) { windowStart = t; sent = 0; }
    const k = `${e.code}|${e.scope ?? ''}`;
    const prev = last.get(k);
    if ((prev !== undefined && t - prev < dedupeMs) || sent >= maxPerMinute) return;
    last.set(k, t); sent++;
    // ห้ามรอ/ห้าม throw: การ log ล้มเหลวต้องไม่ทำให้ผู้ใช้เจอ error ซ้อน
    void Promise.resolve(opts.rpc('log_client_error', {
      p: {
        code: e.code, request_id: e.requestId, scope: e.scope ?? null, source: e.raw.source,
        raw_code: e.raw.rawCode ? scrub(e.raw.rawCode).slice(0, 64) : null,
        http_status: e.status ?? null,
        raw_message: e.raw.rawMessage ? scrub(e.raw.rawMessage) : null,
        route: opts.route().slice(0, 200), app_version: opts.appVersion,
      },
    })).catch(() => undefined);
  };
}

