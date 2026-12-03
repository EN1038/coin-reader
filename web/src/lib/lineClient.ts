// LINE Login ฝั่งเบราว์เซอร์: nonce ผูกกับแท็บนี้ กัน login CSRF
// (เซิร์ฟเวอร์ใส่ค่าเดียวกันกลับมาใน callback — ถ้าไม่ตรง ห้ามแลกโทเค็น)

const KEY = 'sc_line_cn';

function randomB64Url(bytes: number): string {
  const buf = new Uint8Array(bytes);
  crypto.getRandomValues(buf);
  let s = '';
  for (const b of buf) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function newLineClientNonce(): string {
  const n = randomB64Url(24);
  try {
    sessionStorage.setItem(KEY, n);
  } catch {
    /* โหมดส่วนตัวบางตัวห้ามเขียน — callback จะปฏิเสธเอง */
  }
  return n;
}

/** อ่านแล้วลบทิ้งทันที (ใช้ได้ครั้งเดียว) */
export function takeLineClientNonce(): string | null {
  try {
    const v = sessionStorage.getItem(KEY);
    sessionStorage.removeItem(KEY);
    return v;
  } catch {
    return null;
  }
}

export interface LineCallbackParams {
  th: string;
  isNew: boolean;
  linked: boolean;
  error: string;
  c: string;
  x: string;
}

/** แกะ fragment ที่ api/line-login.ts ส่งกลับมา */
export function parseLineCallbackHash(hash: string): LineCallbackParams {
  const q = new URLSearchParams(hash.replace(/^#/, ''));
  const x = q.get('x') || '/';
  return {
    th: q.get('th') || '',
    isNew: q.get('new') === '1',
    linked: q.get('linked') === '1',
    error: q.get('error') || '',
    c: q.get('c') || '',
    // เส้นทางภายในเว็บเท่านั้น
    x: x.startsWith('/') && !x.startsWith('//') && !x.includes('\\') ? x : '/',
  };
}
