export * from './AppError.ts';
export * from './codes.ts';
export * from './translate.ts';
export * from './notify.ts';
export * from './report.ts';

import { AppError } from './AppError.ts';
import type { ErrorCode } from './codes.ts';

/** ตรวจว่า error เป็น AppError (และรหัสตรงถ้าระบุ): isAppError(e, 'AUTH-002') */
export function isAppError(e: unknown, code?: ErrorCode): e is AppError {
  return e instanceof AppError && (code === undefined || e.code === code);
}