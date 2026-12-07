// Phase 6: guardrail — ทุกรหัสที่เขียนเป็น literal ใน src (รวม mock/real) ต้องมีใน catalog
// และทุกแม็ป (token/HTTP/PG/payment/scope) ต้องชี้ไปยังรหัสที่มีจริง
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  ERRORS,
  RPC_TOKEN_TO_CODE,
  AUTH_CODE_TO_CODE,
  PG_CODE_TO_CODE,
  STORAGE_STATUS_TO_CODE,
  HTTP_STATUS_TO_CODE,
  API_ERROR_TO_CODE,
  PAYMENT_FAILURE_TO_CODE,
  LEGACY_API_CODE_TO_CODE,
  SCOPE_OVERRIDES,
} from '../src/lib/errors/codes.ts';

const here = path.dirname(fileURLToPath(import.meta.url));
const SRC = path.join(here, '..', 'src');
const known = new Set(Object.keys(ERRORS));

function walk(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => {
    const p = path.join(dir, d.name);
    if (d.isDirectory()) return walk(p);
    return /\.(ts|tsx)$/.test(d.name) ? [p] : [];
  });
}

const CODE_LITERAL = /['"`]([A-Z]{2,5}-\d{3})['"`]/g;
const AUDIENCES = new Set(['reader', 'writer', 'admin', 'system']);

test('ทุกรหัส literal ใน src (รวม mock/real) มีอยู่ใน catalog', () => {
  const missing: string[] = [];
  for (const file of walk(SRC)) {
    const rel = path.relative(SRC, file);
    if (rel.startsWith(path.join('lib', 'errors'))) continue; // catalog และตัวแปลเอง
    const text = fs.readFileSync(file, 'utf8');
    for (const m of text.matchAll(CODE_LITERAL)) {
      if (!known.has(m[1]!)) missing.push(`${rel}: ${m[1]}`);
    }
  }
  assert.deepEqual(missing, [], 'มีรหัสที่ไม่อยู่ใน ERRORS — เพิ่มใน codes.ts ก่อน');
});

test('ทุกแม็ปชี้ไปยังรหัสที่มีอยู่จริงใน catalog', () => {
  const maps: Record<string, Record<string, string>> = {
    RPC_TOKEN_TO_CODE,
    AUTH_CODE_TO_CODE,
    PG_CODE_TO_CODE,
    STORAGE_STATUS_TO_CODE,
    HTTP_STATUS_TO_CODE,
    API_ERROR_TO_CODE,
    PAYMENT_FAILURE_TO_CODE,
    LEGACY_API_CODE_TO_CODE,
  };
  const broken: string[] = [];
  for (const [name, map] of Object.entries(maps)) {
    for (const [key, code] of Object.entries(map)) {
      if (!known.has(code)) broken.push(`${name}.${key} -> ${code}`);
    }
  }
  for (const [scope, map] of Object.entries(SCOPE_OVERRIDES as Record<string, Record<string, string>>)) {
    for (const [key, code] of Object.entries(map)) {
      if (!known.has(code)) broken.push(`SCOPE_OVERRIDES.${scope}.${key} -> ${code}`);
    }
  }
  assert.deepEqual(broken, []);
});

test('catalog ทุกรายการมีข้อความไทยและ audience ที่รู้จัก', () => {
  const bad: string[] = [];
  for (const [code, def] of Object.entries(ERRORS)) {
    if (!def.th || !def.th.trim()) bad.push(`${code}: ไม่มีข้อความ`);
    if (!AUDIENCES.has(def.audience)) bad.push(`${code}: audience ไม่รู้จัก (${def.audience})`);
  }
  assert.deepEqual(bad, []);
});

