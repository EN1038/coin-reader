// web/src/lib/errors/notify.ts
import { AppError } from './AppError.ts';
import { ERRORS, type ErrorCode } from './codes.ts';
import { toAppError, type TranslateContext } from './translate.ts';

/** ให้ ToastProvider ตั้งค่าตอน mount (เดิมมี `toast` ที่ components/Toast.tsx) */
export interface ToastSink { error(message: string): void; info(message: string): void; ok(message: string): void }
let sink: ToastSink | null = null;
export const setToastSink = (s: ToastSink | null) => { sink = s; };

type Reporter = (e: AppError) => void;
let reporter: Reporter = () => {};
export const setErrorReporter = (r: Reporter) => { reporter = r; };
/** รายงานตรง ๆ (เช่น ErrorBoundary) — ไม่ผ่าน toast */
export function reportAppError(e: AppError): void { reporter(e); }

/** ใช้ใน catch ทุกที่: แปลง + log + แสดง toast; คืน AppError ให้ branch ต่อได้ */
export function notifyError(err: unknown, ctx: TranslateContext = {}): AppError {
  const e = toAppError(err, ctx);
  const def = ERRORS[e.code] as { report?: boolean };
  if (def.report || e.code === 'SYS-999') reporter(e);
  if (typeof import.meta !== 'undefined' && (import.meta as { env?: { DEV?: boolean } }).env?.DEV) {
    // dev เท่านั้น: เห็นต้นเหตุเต็ม แต่ไม่ขึ้นหน้าจอผู้ใช้
    console.groupCollapsed(`[AppError] ${e.code} ${e.requestId}`);
    console.log({ scope: e.scope, raw: e.raw });
    console.groupEnd();
  }
  sink?.error(e.display);
  return e;
}

/** validation ฝั่ง client (ไม่ผ่าน translator): notifyCode('VAL-004') */
export function notifyCode(code: ErrorCode, params?: Record<string, string | number>): AppError {
  const e = new AppError(code, { raw: { source: 'client' }, params });
  sink?.error(e.display);
  return e;
}
