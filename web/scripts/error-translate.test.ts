import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { toAppError, appErrorFromResponse, extractToken } from '../src/lib/errors/translate.ts';
import { createErrorReporter, scrub } from '../src/lib/errors/report.ts';
import {
  ERRORS, RPC_TOKEN_TO_CODE, AUTH_CODE_TO_CODE, PG_CODE_TO_CODE, STORAGE_STATUS_TO_CODE,
  HTTP_STATUS_TO_CODE, API_ERROR_TO_CODE, OMISE_FAILURE_TO_CODE, LEGACY_API_CODE_TO_CODE, SCOPE_OVERRIDES,
} from '../src/lib/errors/codes.ts';

// ---- จำลอง error ของ supabase-js (โครงสร้างเดียวกับของจริง) ----
const authErr = (code: string, status: number, message: string, name = 'AuthApiError') =>
  Object.assign(new Error(message), { __isAuthError: true, name, code, status });
test('login: wrong password → AUTH-001 (ตัวอย่างหลักของ spec)', () => {
  const e = toAppError(authErr('invalid_credentials', 400, 'Invalid login credentials'), { scope: 'login' });
  assert.equal(e.code, 'AUTH-001');
  assert.equal(e.display, 'อีเมลหรือรหัสผ่านไม่ถูกต้อง (AUTH-001)');
  assert.ok(!/invalid/i.test(e.display));
});
test('login: GoTrue เก่าไม่ส่ง code → fallback regex', () => {
  assert.equal(toAppError(authErr('', 400, 'Invalid login credentials'), { scope: 'login' }).code, 'AUTH-001');
});
test('login: email_not_confirmed → AUTH-002', () => {
  assert.equal(toAppError(authErr('email_not_confirmed', 400, 'Email not confirmed'), { scope: 'login' }).code, 'AUTH-002');
});
