// web/src/lib/errors/AppError.ts
import { ERRORS, type ErrorCode } from './codes.ts';

export type ErrorSource =
  | 'app' | 'auth' | 'postgrest' | 'rpc' | 'storage' | 'http' | 'network' | 'client' | 'legacy' | 'unknown';

export interface RawErrorInfo {
  source: ErrorSource;
  /** รหัสดิบ เช่น 'invalid_credentials' | 'P0001' | 'INSUFFICIENT_COINS' | 'PGRST202' */
  rawCode?: string;
  rawStatus?: number;
  /** ข้อความดิบ (ตัดความยาว + scrub แล้วก่อนส่ง log) — ห้ามแสดงผู้ใช้ */
  rawMessage?: string;
}

/** 5 อักษรสุ่ม base36 + เวลา — พอสำหรับค้น log; ไม่ใช่ secret */
export function newRequestId(): string {
  const rnd = typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID().replace(/-/g, '').slice(0, 8)
    : Math.random().toString(36).slice(2, 10);
  return rnd;
}

export class AppError extends Error {
  readonly code: ErrorCode;
  readonly requestId: string;
  readonly at: string;
  readonly raw: RawErrorInfo;
  /** ตัวแปรสำหรับ template ข้อความ เช่น { min: 200 } */
  readonly params?: Record<string, string | number>;
  /** scope ของจุดเรียก เช่น 'login' | 'upload:avatar' */
  readonly scope?: string;
  /** HTTP status ที่ใช้ภายใน (ไม่แสดงผู้ใช้) */
  readonly status?: number;
  readonly serverRequestId?: string;
  /** ช่วง migrate เท่านั้น: ข้อความไทยที่นักพัฒนาเขียนไว้ใน ApiError เดิม (ไม่ใช่ข้อความดิบจากต้นทาง) */
  readonly override?: string;

  constructor(code: ErrorCode, init: {
    raw: RawErrorInfo; params?: Record<string, string | number>; scope?: string;
    status?: number; serverRequestId?: string; cause?: unknown; override?: string;
  }) {
    super(ERRORS[code].th, { cause: init.cause });
    this.name = 'AppError';
    this.code = code;
    this.requestId = newRequestId();
    this.at = new Date().toISOString();
    this.raw = init.raw;
    this.params = init.params;
    this.scope = init.scope;
    this.status = init.status ?? init.raw.rawStatus;
    this.serverRequestId = init.serverRequestId;
    this.override = init.override;
  }

  /** ข้อความไทยพร้อม interpolate (ยังไม่ต่อรหัส) */
  get userMessage(): string {
    if (this.override) return this.override;
    return interpolate(ERRORS[this.code].th, this.params);
  }

  /** ข้อความสำหรับ toast: "ข้อความ (AUTH-001)" */
  get display(): string {
    const def = ERRORS[this.code] as { hideCode?: boolean };
    if (def.hideCode) return this.userMessage;
    const ref = this.code === 'SYS-999' ? ` · อ้างอิง ${this.requestId}` : '';
    return `${this.userMessage} (${this.code}${ref})`;
  }
}

export function interpolate(tpl: string, params?: Record<string, string | number>): string {
  if (!params) return tpl;
  return tpl.replace(/\{(\w+)\}/g, (_, k: string) => (k in params ? String(params[k]) : `{${k}}`));
}

/** สร้าง AppError จากรหัสใน catalog (ข้อความอยู่ที่ codes.ts ที่เดียว) — ใช้ร่วมกันใน real/mock api */
export function appErr(code: ErrorCode, status?: number, cause?: unknown): AppError {
  return new AppError(code, { raw: { source: 'app', rawStatus: status }, status, cause });
}
