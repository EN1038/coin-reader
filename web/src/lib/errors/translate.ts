// web/src/lib/errors/translate.ts
import { AppError, type RawErrorInfo } from './AppError.ts';
import {
  API_ERROR_TO_CODE, AUTH_CODE_TO_CODE, ERRORS, HTTP_STATUS_TO_CODE, LEGACY_API_CODE_TO_CODE,
  PAYMENT_FAILURE_TO_CODE, PG_CODE_TO_CODE, RPC_TOKEN_TO_CODE, SCOPE_OVERRIDES, STORAGE_STATUS_TO_CODE,
  UNKNOWN_CODE, type ErrorCode,
} from './codes.ts';

export interface TranslateContext {
  /** จุดเรียก: 'login' | 'signup' | 'otp' | 'verify_otp' | 'reset' | 'change_password' | 'close_account'
   *  | 'comment' | 'topup' | 'payout' | 'takedown' | 'coin_pack' | 'upload:avatar' | 'upload:cover' | ... */
  scope?: string;
  params?: Record<string, string | number>;
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null;
const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const num = (v: unknown): number | undefined => (typeof v === 'number' ? v : typeof v === 'string' && /^\d+$/.test(v) ? Number(v) : undefined);

const TOKEN_RE = /^([A-Z][A-Z0-9_]{2,})(?::.*)?$/;          // INSUFFICIENT_COINS | UNKNOWN_KIND:foo
const DIRECT_CODE_RE = /^[A-Z]{2,5}-\d{3}$/;                 // PAY-001 (ถ้า RPC raise รหัสใหม่ตรง ๆ)
const NETWORK_RE = /failed to fetch|networkerror|network request failed|load failed|err_connection|err_internet|fetch failed|aborterror|timeout/i;

/** fallback สุดท้าย: regex กับข้อความอังกฤษของ GoTrue/PostgREST (ใช้เมื่อไม่มี error.code เช่น ApiError เดิมที่ห่อ message ดิบ)
 *  key = ชื่อ error.code ของ Supabase Auth (ใช้ตาราง AUTH_CODE_TO_CODE + SCOPE_OVERRIDES ร่วมกัน) */
const AUTH_MESSAGE_RULES: Array<[RegExp, string]> = [
  [/invalid login credentials/i, 'invalid_credentials'],
  [/email not confirmed/i, 'email_not_confirmed'],
  [/user already registered|already been registered/i, 'user_already_exists'],
  [/token has expired or is invalid/i, 'otp_expired'],
  [/password should be at least|weak password/i, 'weak_password'],
  [/new password should be different/i, 'same_password'],
  [/for security purposes, you can only request this|email rate limit exceeded|too many requests/i, 'over_email_send_rate_limit'],
  [/signups? not allowed/i, 'signup_disabled'],
  [/error sending (confirmation|recovery|magic link|otp) email/i, 'unexpected_failure'],
];
const PG_MESSAGE_RULES: Array<[RegExp, ErrorCode]> = [
  [/row-level security/i, 'PERM-001'],
  [/duplicate key value/i, 'VAL-023'],
  [/jwt expired|invalid jwt/i, 'AUTH-004'],
  [/schema cache|could not find the function/i, 'SYS-002'],
];
export function fromEnglishMessage(message: string, ctx: TranslateContext): ErrorCode | undefined {
  for (const [re, key] of AUTH_MESSAGE_RULES) {
    if (re.test(message)) return pick(ctx.scope, key) ?? AUTH_CODE_TO_CODE[key];
  }
  for (const [re, code] of PG_MESSAGE_RULES) {
    if (re.test(message)) return code === 'PERM-001' ? (pick(ctx.scope, '42501') ?? code) : code;
  }
  return undefined;
}

function pick(scope: string | undefined, key: string): ErrorCode | undefined {
  return scope ? SCOPE_OVERRIDES[scope]?.[key] : undefined;
}

/** token ใน message ของ RAISE EXCEPTION (ต้องเป็นทั้งข้อความ ไม่ regex กลางประโยค) */
export function extractToken(message: string): string | null {
  const m = TOKEN_RE.exec(message.trim());
  return m ? m[1] : null;
}

function make(code: ErrorCode, raw: RawErrorInfo, ctx: TranslateContext, extra: { serverRequestId?: string; cause?: unknown; override?: string } = {}) {
  return new AppError(code, { raw, scope: ctx.scope, params: ctx.params, serverRequestId: extra.serverRequestId, cause: extra.cause, override: extra.override });
}

function fromMessageToken(message: string, raw: RawErrorInfo, ctx: TranslateContext, cause: unknown): AppError | null {
  const msg = message.trim();
  if (DIRECT_CODE_RE.test(msg) && msg in ERRORS) return make(msg as ErrorCode, raw, ctx, { cause });
  const token = extractToken(msg);
  if (!token) return null;
  const code = pick(ctx.scope, token)
    ?? RPC_TOKEN_TO_CODE[token]
    ?? RPC_TOKEN_TO_CODE[`${token}:%`]            // UNKNOWN_KIND:% / UNKNOWN_FIELD:% (raise ... '...:%', x)
    ?? API_ERROR_TO_CODE[token]
    ?? (token.startsWith('INVALID_') ? 'VAL-001' : undefined);   // INVALID_<KEY> ที่สร้างแบบ dynamic (0095:104)
  return code ? make(code, { ...raw, rawCode: raw.rawCode ?? token }, ctx, { cause }) : null;
}

/** DETAIL ของ RAISE: JSON object ตื้น ๆ เช่น {"min":200,"max":50000} → ใช้เติม {min}/{max} ในข้อความ */
export function paramsFromDetails(details: unknown): Record<string, string | number> {
  if (typeof details !== 'string' || !details.startsWith('{')) return {};
  try {
    const o = JSON.parse(details) as Record<string, unknown>;
    const out: Record<string, string | number> = {};
    for (const [k, v] of Object.entries(o)) if (typeof v === 'number' || (typeof v === 'string' && v.length <= 60)) out[k] = v;
    return out;
  } catch { return {}; }
}

export function isOffline(): boolean {
  return typeof navigator !== 'undefined' && navigator.onLine === false;
}

export function toAppError(err: unknown, ctx: TranslateContext = {}): AppError {
  if (err instanceof AppError) return err;

  // ---- 0a) ข้อความดิบ (string) เช่น token จาก RAISE EXCEPTION ที่ส่งมาเป็นข้อความเฉย ๆ ----
  if (typeof err === 'string') {
    const raw: RawErrorInfo = { source: 'client', rawMessage: err };
    return fromMessageToken(err, raw, ctx, undefined) ?? make(UNKNOWN_CODE, raw, ctx);
  }

  // ---- 0) ApiError เดิม (ช่วงเปลี่ยนผ่าน): มี status + code (legacy) ----
  if (err instanceof Error && err.name === 'ApiError') {
    const legacy = str((err as unknown as Obj).code);
    const status = num((err as unknown as Obj).status);
    const raw: RawErrorInfo = { source: 'legacy', rawCode: legacy, rawStatus: status, rawMessage: err.message };
    // VALIDATION/UNKNOWN เดิมมักห่อ message ดิบ → ลองแกะ token / network ก่อน
    const viaToken = fromMessageToken(err.message, raw, ctx, err);
    if (viaToken) return viaToken;
    if (NETWORK_RE.test(err.message)) return make(isOffline() ? 'NET-001' : 'NET-002', raw, ctx, { cause: err });
    const viaText = fromEnglishMessage(err.message, ctx);
    if (viaText) return make(viaText, raw, ctx, { cause: err });
    const code = pick(ctx.scope, legacy) ?? LEGACY_API_CODE_TO_CODE[legacy] ?? (status ? HTTP_STATUS_TO_CODE[String(status)] : undefined) ?? UNKNOWN_CODE;
    // ข้อความไทยที่ dev เขียนเองใน `new ApiError(…, 'กรุณากรอกอีเมล')` → คงไว้ชั่วคราว (Phase 4 ย้ายเข้า catalog แล้วลบทางนี้)
    const authored = /[\u0E00-\u0E7F]/.test(err.message) ? err.message : undefined;
    return make(code, raw, ctx, { cause: err, override: authored });
  }

  // ---- 1) offline / network (ก่อนอย่างอื่น: error จาก fetch ล้มเหลวไม่มี code) ----
  if (isOffline()) {
    return make('NET-001', { source: 'network', rawMessage: err instanceof Error ? err.message : String(err) }, ctx, { cause: err });
  }

  if (isObj(err)) {
    const name = str(err.name);
    const message = str(err.message);
    const code = str(err.code);
    const status = num(err.status) ?? num(err.statusCode);

    // ---- 2) Supabase Auth (supabase-js ตั้ง __isAuthError = true) ----
    if (err.__isAuthError === true) {
      const raw: RawErrorInfo = { source: 'auth', rawCode: code || name, rawStatus: status, rawMessage: message };
      if (name === 'AuthRetryableFetchError' || status === 0) return make('NET-002', raw, ctx, { cause: err });
      if (name === 'AuthSessionMissingError') return make('AUTH-004', raw, ctx, { cause: err });
      if (name === 'AuthWeakPasswordError') return make('AUTH-007', raw, ctx, { cause: err });
      if (name === 'AuthInvalidCredentialsError') return make('VAL-002', raw, ctx, { cause: err });
      let target: ErrorCode | undefined = pick(ctx.scope, code) ?? AUTH_CODE_TO_CODE[code];
      if (!target && status === 429) target = ctx.scope && ['signup', 'otp', 'reset'].includes(ctx.scope) ? 'RATE-002' : 'RATE-001';
      if (!target && status && status >= 500) target = ctx.scope && ['signup', 'otp', 'reset'].includes(ctx.scope) ? 'AUTH-018' : 'SYS-003';
      // fallback regex เฉพาะ GoTrue เวอร์ชันเก่าที่ไม่ส่ง code
      if (!target) target = fromEnglishMessage(message, ctx);
      return make(target ?? UNKNOWN_CODE, raw, ctx, { cause: err });
    }

    // ---- 3) Supabase Storage (__isStorageError) ----
    if (err.__isStorageError === true) {
      const raw: RawErrorInfo = { source: 'storage', rawCode: str(err.statusCode) || String(status ?? ''), rawStatus: status, rawMessage: message };
      const scoped = pick(ctx.scope, '*storage');
      const byStatus = STORAGE_STATUS_TO_CODE[str(err.statusCode) || String(status ?? '')];
      // 413/415 สำคัญกว่าข้อความเฉพาะ scope เพราะผู้ใช้แก้เองได้
      if (byStatus === 'UPL-001' || byStatus === 'UPL-002') return make(byStatus, raw, ctx, { cause: err });
      if (/exceeded the maximum allowed size|payload too large/i.test(message)) return make('UPL-001', raw, ctx, { cause: err });
      if (/mime type|not supported/i.test(message)) return make('UPL-002', raw, ctx, { cause: err });
      if (/row-level security|unauthorized/i.test(message)) return make('UPL-010', raw, ctx, { cause: err });
      if (/bucket not found/i.test(message)) return make('UPL-012', raw, ctx, { cause: err });
      if (/already exists|duplicate/i.test(message)) return make('UPL-011', raw, ctx, { cause: err });
      if (NETWORK_RE.test(message)) return make('NET-002', raw, ctx, { cause: err });
      return make(scoped ?? byStatus ?? 'UPL-009', raw, ctx, { cause: err });
    }

    // ---- 4) PostgREST / Postgres (โครงสร้าง {message, details, hint, code}) ----
    if (typeof err.code === 'string' && ('details' in err || 'hint' in err) && message !== undefined) {
      const raw: RawErrorInfo = { source: code === 'P0001' ? 'rpc' : 'postgrest', rawCode: code, rawStatus: status, rawMessage: message };
      // 4.0 DB ปักรหัสใหม่ตรง ๆ ผ่าน HINT (raise exception 'TOKEN' using hint = 'PAY-200') + ส่งตัวแปรผ่าน DETAIL (JSON)
      const hint = str(err.hint).trim();
      const withParams: TranslateContext = { ...ctx, params: { ...paramsFromDetails(err.details), ...ctx.params } };
      if (DIRECT_CODE_RE.test(hint) && hint in ERRORS) return make(hint as ErrorCode, raw, withParams, { cause: err });
      // 4.1 token ใน message มาก่อนเสมอ (RAISE EXCEPTION 'TOKEN' และ SQLSTATE 23514/P0001)
      const viaToken = fromMessageToken(message, raw, withParams, err);
      if (viaToken) return viaToken;
      // 4.2 ข้อความ "duplicate key ... works_slug_key"
      if (code === '23505' && /works_slug_key|_slug_key/i.test(message)) return make('VAL-019', raw, ctx, { cause: err });
      if (code === '' && NETWORK_RE.test(message)) return make('NET-002', raw, ctx, { cause: err });   // supabase-js: fetch ล้มเหลวมา code ว่าง
      const target = pick(ctx.scope, code) ?? PG_CODE_TO_CODE[code];
      if (target) return make(target, raw, ctx, { cause: err });
      const viaText = fromEnglishMessage(message, ctx);
      if (viaText) return make(viaText, raw, ctx, { cause: err });
      return make(UNKNOWN_CODE, raw, ctx, { cause: err });
    }

    // ---- 5) ผลตอบกลับ HTTP ของ /api/* หรือ Edge Function: { ok:false, error:'X', request_id } ----
    if (typeof err.error === 'string' || (typeof err.status === 'number' && typeof err.message === 'string')) {
      const apiCode = str(err.error) || message;
      const raw: RawErrorInfo = { source: 'http', rawCode: apiCode, rawStatus: status, rawMessage: message };
      const rid = str(err.request_id) || undefined;
      const direct = fromMessageToken(apiCode, raw, ctx, err);
      if (direct) return make(direct.code, raw, ctx, { serverRequestId: rid, cause: err });
      const byStatus = status ? HTTP_STATUS_TO_CODE[String(status)] : undefined;
      if (byStatus) return make(byStatus, raw, ctx, { serverRequestId: rid, cause: err });
    }

    // ---- 6) Error ธรรมดา (message = token, หรือ network) ----
    if (err instanceof Error || message) {
      const raw: RawErrorInfo = { source: 'client', rawCode: name || undefined, rawMessage: message };
      const viaToken = fromMessageToken(message, raw, ctx, err);
      if (viaToken) return viaToken;
      if (NETWORK_RE.test(message) || name === 'TypeError' && /fetch/i.test(message)) return make('NET-002', raw, ctx, { cause: err });
      if (name === 'AbortError' || name === 'TimeoutError') return make('NET-003', raw, ctx, { cause: err });
      // Error ธรรมดาที่นักพัฒนาเขียนข้อความไทยเอง (เช่น lib/chapterUpload.ts) → คงข้อความ ไม่ต่อรหัส (ช่วง migrate)
      if (err instanceof Error && /[\u0E00-\u0E7F]/.test(message) && name === 'Error') return make('SYS-017', raw, ctx, { cause: err, override: message });
      return make(UNKNOWN_CODE, raw, ctx, { cause: err });
    }
  }

  return make(UNKNOWN_CODE, { source: 'unknown', rawMessage: String(err) }, ctx, { cause: err });
}

/** ใช้เมื่ออ่าน body JSON ไปแล้ว (เช่น ต้องตรวจ body.ok ก่อน) */
export function appErrorFromBody(status: number, body: Obj, ctx: TranslateContext = {}): AppError {
  const failure = str(body.failure_code);
  if (failure && PAYMENT_FAILURE_TO_CODE[failure]) {
    return make(PAYMENT_FAILURE_TO_CODE[failure], { source: 'http', rawCode: failure, rawStatus: status }, ctx, { serverRequestId: str(body.request_id) || undefined });
  }
  return toAppError({ error: str(body.error), status, message: str(body.error), request_id: body.request_id }, ctx);
}

/** ใช้กับ HTTP response ที่ได้จาก fetch('/api/...') โดยตรง */
export async function appErrorFromResponse(res: Response, ctx: TranslateContext = {}): Promise<AppError> {
  let body: Obj = {};
  try { body = (await res.json()) as Obj; } catch { /* ไม่ใช่ JSON */ }
  return appErrorFromBody(res.status, body, ctx);
}

/** User-facing message for a failed payment status. */
export function describePaymentFailure(failureCode: string | null | undefined): string {
  const code = mapPaymentFailure(failureCode);
  return `${ERRORS[code].th} (${code})`;
}

/** ตรวจรหัสจาก catalog แทนการเทียบ err.code (รองรับ ApiError เดิมด้วย) — ใช้กับ control flow เท่านั้น */
export function isCode(err: unknown, code: ErrorCode): boolean {
  return toAppError(err).code === code;
}

export function mapPaymentFailure(code: string | null | undefined): ErrorCode {
  return PAYMENT_FAILURE_TO_CODE[String(code || '').trim().toLowerCase()] ?? 'PAY-109';
}

