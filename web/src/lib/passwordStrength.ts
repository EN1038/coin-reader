export type PasswordCheck = {
  id: string;
  ok: boolean;
  label: string;
  /** Required to submit; optional rules stay as soft hints. */
  required: boolean;
};

export type PasswordStrength = {
  score: 0 | 1 | 2 | 3 | 4;
  label: string;
  percent: number;
  checks: PasswordCheck[];
  acceptable: boolean;
};

export function evaluatePassword(password: string): PasswordStrength {
  const checks: PasswordCheck[] = [
    { id: 'len', ok: password.length >= 8, label: 'อย่างน้อย 8 ตัวอักษร', required: true },
    { id: 'lower', ok: /[a-z\u0E00-\u0E7F]/.test(password), label: 'มีตัวอักษรพิมพ์เล็ก', required: true },
    { id: 'upper', ok: /[A-Z]/.test(password), label: 'มีตัวอักษรพิมพ์ใหญ่ (A–Z)', required: true },
    { id: 'num', ok: /\d/.test(password), label: 'มีตัวเลข', required: true },
    { id: 'special', ok: /[^A-Za-z0-9\u0E00-\u0E7F]/.test(password), label: 'มีอักขระพิเศษ (!@#…)', required: false },
  ];

  if (!password) {
    return { score: 0, label: 'ยังไม่ได้ตั้ง', percent: 0, checks, acceptable: false };
  }

  const passed = checks.filter((c) => c.ok).length;
  const requiredOk = checks.filter((c) => c.required).every((c) => c.ok);
  let score: PasswordStrength['score'] = 1;
  if (passed >= 2) score = 2;
  if (passed >= 3) score = 3;
  if (passed >= 4) score = 4;
  if (passed === 5 && password.length >= 12) score = 4;

  const labels = ['ยังไม่ได้ตั้ง', 'อ่อน', 'พอใช้', 'ดี', 'แข็งแรง'] as const;

  return {
    score,
    label: labels[score],
    percent: (score / 4) * 100,
    checks,
    acceptable: requiredOk,
  };
}
