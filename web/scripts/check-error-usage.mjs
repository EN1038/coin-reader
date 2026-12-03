// web/scripts/check-error-usage.mjs — กันของเก่ากลับมา (รันใน CI: `node scripts/check-error-usage.mjs`)
// ใช้ได้กับ Node ธรรมดา ไม่ต้อง build
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(process.argv[2] ?? 'src');
const ALLOW = new Set(['components/Toast.tsx', 'lib/errors/notify.ts']);
const RULES = [
  // 1) ห้ามเรียก toast.error ตรง ๆ — ใช้ notifyError / notifyCode
  { id: 'no-direct-toast-error', re: /\btoast\.error\(/, files: (f) => !ALLOW.has(f) && !f.startsWith('lib/mock/') },
  // 2) ห้ามห่อ error.message ของ Supabase เป็น ApiError (ทำให้ข้อความอังกฤษหลุดถึงผู้ใช้)
  { id: 'no-raw-message-wrap', re: /new ApiError\([^)]*\b(?:error|authErr|upErr|e|err)\??\.message\b/, files: (f) => f.startsWith('lib/real/') },
  // 3) ห้ามแสดง .message ของ error ใน UI
  { id: 'no-ui-error-message', re: /toast\.\w+\([^)]*\b(?:err|e|error)\.message\b/, files: (f) => !f.startsWith('lib/mock/') },
];
const hits = Object.fromEntries(RULES.map((r) => [r.id, []]));
(function walk(dir) {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, ent.name);
    if (ent.isDirectory()) { walk(p); continue; }
    if (!/\.(ts|tsx)$/.test(ent.name)) continue;
    const rel = path.relative(root, p).split(path.sep).join('/');
    fs.readFileSync(p, 'utf8').split('\n').forEach((line, i) => {
      if (/^\s*(\/\/|\*)/.test(line)) return;
      for (const r of RULES) if (r.files(rel) && r.re.test(line)) hits[r.id].push(`${rel}:${i + 1}`);
    });
  }
})(root);
let bad = 0;
for (const [id, list] of Object.entries(hits)) {
  console.log(`${list.length === 0 ? 'OK  ' : 'FAIL'} ${id}: ${list.length}`);
  if (process.env.VERBOSE) list.forEach((x) => console.log('   ', x));
  bad += list.length;
}
// ระหว่าง migrate: BASELINE=<จำนวน> เพื่อ "ห้ามเพิ่ม" แล้วลดเป็น 0 ทีละ phase
// baseline ปัจจุบัน (Phase 2): ห้ามเพิ่มจากนี้ — ลดลงเรื่อย ๆ จนเป็น 0 (Phase 3–4)
const DEFAULT_BASELINE = 0; // Phase 6: ลดเป็น 0 แล้ว — ห้ามเพิ่ม toast.error / errMessage / ข้อความไทยดิบใน UI
const baseline = Number(process.env.BASELINE ?? DEFAULT_BASELINE);
process.exit(bad > baseline ? 1 : 0);
