/**
 * เทมเพลตและการส่งเมลยืนยันตัวตนของ Supabase Auth (ภาษาไทย)
 * - ไม่ import อะไร เพื่อให้เทสต์รันด้วย node --experimental-strip-types ได้
 * - สมัคร / OTP / เปลี่ยนอีเมล / ยืนยันตัวตน ใช้รหัส 6 หลัก (แอปกรอกรหัสเอง)
 * - รีเซ็ตรหัสผ่านและคำเชิญ ใช้ลิงก์ (แอปใช้ resetPasswordForEmail พร้อม redirect)
 */

export type AuthEmailType =
  | 'signup'
  | 'magiclink'
  | 'recovery'
  | 'email_change'
  | 'reauthentication'
  | 'invite';

export interface AuthHookPayload {
  user?: { id?: string; email?: string; new_email?: string };
  email_data?: {
    token?: string;
    token_hash?: string;
    redirect_to?: string;
    email_action_type?: string;
  };
}

export interface BuiltAuthEmail {
  to: string;
  subject: string;
  /** หัวข้อในเนื้อเมล — ต้องตรงกับ subject (ไม่นับส่วน " - Stock Comic") */
  heading: string;
  html: string;
  text: string;
}

const APP_NAME = 'Stock Comic';

const COPY: Record<AuthEmailType, { subject: string; heading: string; intro: string; mode: 'code' | 'link' }> = {
  signup: {
    subject: `ยืนยันอีเมลของคุณ - ${APP_NAME}`,
    heading: 'ยืนยันอีเมลของคุณ',
    intro: 'กรอกรหัสด้านล่างในหน้าเว็บเพื่อยืนยันอีเมลและเปิดใช้งานบัญชี',
    mode: 'code',
  },
  magiclink: {
    subject: `รหัสเข้าสู่ระบบ - ${APP_NAME}`,
    heading: 'รหัสเข้าสู่ระบบ',
    intro: 'กรอกรหัสด้านล่างในหน้าเว็บเพื่อดำเนินการต่อ',
    mode: 'code',
  },
  email_change: {
    subject: `ยืนยันการเปลี่ยนอีเมล - ${APP_NAME}`,
    heading: 'ยืนยันการเปลี่ยนอีเมล',
    intro: 'กรอกรหัสด้านล่างในหน้าเว็บเพื่อยืนยันการเปลี่ยนอีเมลบัญชี',
    mode: 'code',
  },
  reauthentication: {
    subject: `รหัสยืนยันตัวตน - ${APP_NAME}`,
    heading: 'รหัสยืนยันตัวตน',
    intro: 'ใช้รหัสนี้เพื่อยืนยันตัวตนก่อนทำรายการที่สำคัญ',
    mode: 'code',
  },
  recovery: {
    subject: `รีเซ็ตรหัสผ่าน - ${APP_NAME}`,
    heading: 'รีเซ็ตรหัสผ่าน',
    intro: 'กดปุ่มด้านล่างเพื่อตั้งรหัสผ่านใหม่ ลิงก์นี้ใช้ได้ครั้งเดียว',
    mode: 'link',
  },
  invite: {
    subject: `คุณได้รับเชิญเข้าใช้งาน ${APP_NAME}`,
    heading: `คุณได้รับเชิญเข้าใช้งาน ${APP_NAME}`,
    intro: 'กดปุ่มด้านล่างเพื่อตั้งรหัสผ่านและเข้าใช้งาน',
    mode: 'link',
  },
};

const CODE_RE = /^\d{4,10}$/;

export function isAuthEmailType(v: unknown): v is AuthEmailType {
  return typeof v === 'string' && Object.prototype.hasOwnProperty.call(COPY, v);
}

export function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const SECURITY_FOOTER =
  'หากคุณไม่ได้ทำรายการนี้ กรุณาเพิกเฉยต่ออีเมลฉบับนี้ อย่าเปิดเผยรหัสหรือลิงก์ให้ผู้อื่น';

export function layout(heading: string, intro: string, inner: string, footer: string = SECURITY_FOOTER): string {
  return `<!doctype html>
<html lang="th">
<body style="margin:0;padding:24px;background:#f5f5f7;font-family:'Sarabun','Noto Sans Thai',Arial,sans-serif;color:#1d1d1f;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0">
    <tr><td align="center">
      <table role="presentation" width="100%" style="max-width:520px;background:#ffffff;border-radius:12px;padding:28px;" cellspacing="0" cellpadding="0">
        <tr><td>
          <h2 style="margin:0 0 12px;font-size:20px;">${escapeHtml(heading)}</h2>
          <p style="margin:0 0 16px;font-size:15px;line-height:1.6;">${escapeHtml(intro)}</p>
          ${inner}
          <p style="margin:24px 0 0;font-size:13px;line-height:1.6;color:#6e6e73;">
            ${escapeHtml(footer)}
          </p>
          <p style="margin:12px 0 0;font-size:12px;color:#8e8e93;">${APP_NAME}</p>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;
}

/** เลือกผู้รับ: การเปลี่ยนอีเมลส่งไปที่อีเมลใหม่ ถ้ามี */
function recipientFor(type: AuthEmailType, payload: AuthHookPayload): string {
  const user = payload.user ?? {};
  if (type === 'email_change' && user.new_email) return user.new_email;
  return user.email ?? '';
}

/**
 * สร้างอีเมลจาก payload ของ Supabase Send Email Hook
 * คืน null ถ้า payload ไม่ถูกต้อง (ไม่มีผู้รับ ประเภทไม่รู้จัก หรือรหัส/ลิงก์ไม่ครบ)
 */
export function buildAuthEmail(
  payload: AuthHookPayload,
  supabaseUrl: string,
): BuiltAuthEmail | null {
  const data = payload.email_data ?? {};
  const type = data.email_action_type;
  if (!isAuthEmailType(type)) return null;

  const to = recipientFor(type, payload).trim();
  if (!to || !to.includes('@')) return null;

  const copy = COPY[type];
  let inner: string;
  let text: string;

  if (copy.mode === 'code') {
    const token = (data.token ?? '').trim();
    if (!CODE_RE.test(token)) return null;
    inner = `<p style="margin:0 0 20px;text-align:center;font-size:30px;font-weight:700;letter-spacing:8px;">${escapeHtml(token)}</p>`;
    text = `${copy.heading}\n\n${copy.intro}\n\nรหัส: ${token}\n`;
  } else {
    const tokenHash = (data.token_hash ?? '').trim();
    if (!tokenHash) return null;
    // Dashboard invitations and recoveries can supply the site root.
    const resetUrl = 'https://stockcomic.com/auth/reset';
    const requested = (data.redirect_to ?? '').trim();
    const redirectTo = requested.startsWith(resetUrl + '?') ? requested : resetUrl;
    const link = `${supabaseUrl.replace(/\/+$/, '')}/auth/v1/verify?token=${encodeURIComponent(tokenHash)}&type=${type}&redirect_to=${encodeURIComponent(redirectTo)}`;
    inner = `<p style="margin:0 0 20px;text-align:center;"><a href="${escapeHtml(link)}" style="display:inline-block;padding:12px 24px;border-radius:999px;background:#1d1d1f;color:#ffffff;text-decoration:none;font-weight:600;">ดำเนินการต่อ</a></p>`;
    text = `${copy.heading}\n\n${copy.intro}\n\n${link}\n`;
  }

  return {
    to,
    subject: copy.subject,
    heading: copy.heading,
    html: layout(copy.heading, copy.intro, inner),
    text,
  };
}

/** ส่งผ่าน Resend API — ใช้ UTF-8 JSON (fetch + JSON.stringify) */
export async function sendViaResend(input: {
  apiKey: string;
  from: string;
  to: string;
  subject: string;
  html: string;
  text: string;
}): Promise<void> {
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${input.apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from: input.from,
      to: [input.to],
      subject: input.subject,
      html: input.html,
      text: input.text,
    }),
  });
  if (!res.ok) {
    // ไม่ log เนื้อหาเมลหรือ token — แค่สถานะ
    throw new Error(`RESEND_HTTP_${res.status}`);
  }
}

/** รหัสยืนยันอีเมลจริงของบัญชีที่สมัครด้วย LINE (ระบบส่งเอง ไม่ผ่าน Supabase hook) */
export function buildEmailBindMail(to: string, code: string): BuiltAuthEmail | null {
  const addr = to.trim();
  const token = code.trim();
  if (!addr.includes('@') || !CODE_RE.test(token)) return null;
  const heading = 'ยืนยันอีเมลที่ผูกกับบัญชี';
  const intro = 'กรอกรหัสด้านล่างในหน้าเว็บเพื่อผูกอีเมลนี้กับบัญชีที่สมัครด้วย LINE รหัสใช้ได้ 10 นาที';
  const inner = `<p style="margin:0 0 20px;text-align:center;font-size:30px;font-weight:700;letter-spacing:8px;">${escapeHtml(token)}</p>`;
  return {
    to: addr,
    subject: `${heading} - ${APP_NAME}`,
    heading,
    html: layout(heading, intro, inner),
    text: `${heading}\n\n${intro}\n\nรหัส: ${token}\n`,
  };
}

/** รหัสยืนยันการถอนเงิน (ระบบส่งเอง ผ่าน API ถอนเงิน — ไม่ผ่าน Supabase hook) */
export function buildPayoutOtpMail(to: string, code: string): BuiltAuthEmail | null {
  const addr = to.trim();
  const token = code.trim();
  if (!addr.includes('@') || !/^\d{6}$/.test(token)) return null;
  const heading = 'รหัสยืนยันการถอนเงิน';
  const intro = 'กรอกรหัสด้านล่างในหน้าเว็บเพื่อยืนยันการถอนเงิน รหัสใช้ได้ 10 นาที';
  const inner = `<p style="margin:0 0 20px;text-align:center;font-size:30px;font-weight:700;letter-spacing:8px;">${escapeHtml(token)}</p>`;
  return {
    to: addr,
    subject: `${heading} - ${APP_NAME}`,
    heading,
    html: layout(heading, intro, inner),
    text: `${heading}\n\n${intro}\n\nรหัส: ${token}\n\n${SECURITY_FOOTER}\n`,
  };
}

// ---------------------------------------------------------------------------
// เมลแจ้งเหตุการณ์ (ถอนเงิน / ใบเสร็จ / Creator / สลิป / เหรียญฟรี)
// อยู่ไฟล์เดียวกับ layout เพื่อไม่ต้อง import ข้ามไฟล์ (เทสต์รันด้วย node strip-types)
// ---------------------------------------------------------------------------

export interface EventEmailContext {
  /** ชื่อผู้รับ (ว่างได้) */
  name: string;
  /** เช่น https://stockcomic.com (ไม่มี / ท้าย) */
  appUrl: string;
}

export interface BuiltEventEmail {
  subject: string;
  /** หัวข้อในเนื้อเมล — ต้องตรงกับ subject (ไม่นับส่วน " - Stock Comic") */
  heading: string;
  html: string;
  text: string;
}

type Payload = Record<string, unknown>;

const FOOTER =
  'อีเมลนี้เป็นการแจ้งเตือนอัตโนมัติจากระบบ กรุณาอย่าตอบกลับ หากมีข้อสงสัยโปรดติดต่อฝ่ายสนับสนุนผ่านเว็บไซต์';

function num(v: unknown): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

function fmtNum(v: unknown): string {
  return num(v).toLocaleString('th-TH', { maximumFractionDigits: 2 });
}

function fmtDate(v: unknown): string {
  const d = new Date(String(v ?? ''));
  if (Number.isNaN(d.getTime())) return '-';
  return d.toLocaleString('th-TH', { timeZone: 'Asia/Bangkok', dateStyle: 'medium', timeStyle: 'short' });
}

function str(v: unknown): string {
  return typeof v === 'string' ? v.trim() : '';
}

interface Spec {
  subject: string;
  heading: string;
  body: string;
  rows: Array<[string, string]>;
  cta?: { label: string; path: string };
}

function specFor(type: string, p: Payload): Spec | null {
  switch (type) {
    case 'payout.requested':
      return {
        subject: `ได้รับคำขอถอนของคุณแล้ว - ${APP_NAME}`,
        heading: 'ได้รับคำขอถอนของคุณแล้ว',
        body: 'ทีมงานได้รับคำขอถอนของคุณแล้ว และจะตรวจสอบตามขั้นตอน เมื่อมีผลจะแจ้งให้ทราบอีกครั้ง',
        rows: [['จำนวนที่ขอถอน', `${fmtNum(p.amount)} Diamond`]],
        cta: { label: 'ดูสถานะการถอน', path: '/writer/payout' },
      };
    case 'payout.approved':
      return {
        subject: `คำขอถอนได้รับอนุมัติ - ${APP_NAME}`,
        heading: 'คำขอถอนได้รับอนุมัติ',
        body: 'คำขอถอนของคุณผ่านการอนุมัติแล้ว ทีมงานกำลังเตรียมโอนเงิน',
        rows: [['จำนวน', `${fmtNum(p.amount)} Diamond`]],
        cta: { label: 'ดูสถานะการถอน', path: '/writer/payout' },
      };
    case 'payout.rejected': {
      const note = str(p.note);
      return {
        subject: `คำขอถอนไม่ได้รับการอนุมัติ - ${APP_NAME}`,
        heading: 'คำขอถอนไม่ได้รับการอนุมัติ',
        body: 'ขออภัย คำขอถอนของคุณยังไม่ผ่านการอนุมัติ',
        rows: [
          ['จำนวน', `${fmtNum(p.amount)} Diamond`],
          ...(note ? ([['เหตุผล', note]] as Array<[string, string]>) : []),
        ],
        cta: { label: 'ดูรายละเอียด', path: '/writer/payout' },
      };
    }
    case 'payout.paid':
      return {
        subject: `โอนเงินถอนเรียบร้อยแล้ว - ${APP_NAME}`,
        heading: 'โอนเงินถอนเรียบร้อยแล้ว',
        body: 'ทีมงานโอนเงินตามคำขอถอนของคุณแล้ว กรุณาตรวจสอบยอดเข้าบัญชีที่แจ้งไว้',
        rows: [
          ['จำนวน', `${fmtNum(p.amount)} Diamond`],
          ['วันที่โอน', fmtDate(p.paid_at)],
        ],
        cta: { label: 'ดูประวัติการถอน', path: '/writer/payout' },
      };
    case 'topup.receipt': {
      const bonus = num(p.bonus_coins);
      const charge = str(p.charge_id);
      return {
        subject: `เติม Gold สำเร็จ - ${APP_NAME}`,
        heading: 'เติม Gold สำเร็จ',
        body: 'ขอบคุณที่เติม Gold กับเรา นี่คือสรุปรายการของคุณ',
        rows: [
          ['ยอดชำระ', `${fmtNum(p.amount_thb)} บาท`],
          ['Gold ที่ได้', `${fmtNum(p.coins)} Gold`],
          ...(bonus > 0 ? ([['โบนัส', `${fmtNum(bonus)} Gold`]] as Array<[string, string]>) : []),
          ['เวลา', fmtDate(p.completed_at)],
          ...(charge ? ([['เลขอ้างอิง', charge]] as Array<[string, string]>) : []),
        ],
        cta: { label: 'ดูกระเป๋าเหรียญ', path: '/wallet' },
      };
    }
    case 'topup.slip_reviewed':
      return {
        subject: `ทีมงานตรวจสลิปของคุณแล้ว - ${APP_NAME}`,
        heading: 'ทีมงานตรวจสลิปของคุณแล้ว',
        body: 'ขอบคุณที่แนบสลิป ทีมงานตรวจสอบเรียบร้อยแล้ว หาก Gold ยังไม่เข้า กรุณาติดต่อฝ่ายสนับสนุนพร้อมแจ้งเลขอ้างอิงรายการ',
        rows: [],
        cta: { label: 'ดูกระเป๋าเหรียญ', path: '/wallet' },
      };
    case 'creator.approved':
      return {
        subject: `คุณได้รับอนุมัติเป็น Creator - ${APP_NAME}`,
        heading: 'คุณได้รับอนุมัติเป็น Creator',
        body: `ยินดีด้วย ใบสมัครของคุณ${str(p.display_name) ? ` (${str(p.display_name)})` : ''} ผ่านการอนุมัติแล้ว เริ่มสร้างผลงานได้เลย`,
        rows: [],
        cta: { label: 'ไปที่หน้า Creator', path: '/writer' },
      };
    case 'creator.rejected':
      return {
        subject: `ใบสมัคร Creator ยังไม่ผ่านการอนุมัติ - ${APP_NAME}`,
        heading: 'ใบสมัคร Creator ยังไม่ผ่านการอนุมัติ',
        body: 'ขออภัย ใบสมัครของคุณยังไม่ผ่านการอนุมัติในครั้งนี้ หากต้องการข้อมูลเพิ่มเติม กรุณาติดต่อฝ่ายสนับสนุน',
        rows: [],
      };
    case 'free_coin.expiring':
      return {
        subject: `เหรียญฟรีของคุณใกล้หมดอายุ - ${APP_NAME}`,
        heading: 'เหรียญฟรีของคุณใกล้หมดอายุ',
        body: 'ใช้ปลดล็อกตอนก่อนหมดอายุ เหรียญที่หมดอายุแล้วจะใช้ไม่ได้และไม่สามารถกู้คืนได้',
        rows: [
          ['เหรียญฟรีที่จะหมดอายุ', `${fmtNum(p.amount)} Gold`],
          ['หมดอายุ', fmtDate(p.expires_at)],
        ],
        cta: { label: 'ดูกระเป๋าเหรียญ', path: '/wallet' },
      };
    default:
      return null;
  }
}

function rowsHtml(rows: Array<[string, string]>): string {
  if (!rows.length) return '';
  const tr = rows
    .map(
      ([k, v]) =>
        `<tr><td style="padding:6px 0;color:#6e6e73;font-size:14px;">${escapeHtml(k)}</td><td style="padding:6px 0;text-align:right;font-size:14px;font-weight:600;">${escapeHtml(v)}</td></tr>`,
    )
    .join('');
  return `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin:0 0 20px;border-top:1px solid #e5e5ea;border-bottom:1px solid #e5e5ea;">${tr}</table>`;
}

/** คืน null ถ้าไม่รู้จักประเภท (worker จะบันทึกว่าล้มเหลว) */
export function renderEventEmail(
  type: string,
  payload: Payload,
  ctx: EventEmailContext,
): BuiltEventEmail | null {
  const spec = specFor(type, payload ?? {});
  if (!spec) return null;

  const name = ctx.name.trim();
  const intro = `${name ? `สวัสดีคุณ ${name} ` : ''}${spec.body}`;
  const base = ctx.appUrl.replace(/\/+$/, '');

  let inner = rowsHtml(spec.rows);
  let link = '';
  if (spec.cta) {
    link = `${base}${spec.cta.path}`;
    inner += `<p style="margin:0 0 4px;text-align:center;"><a href="${escapeHtml(link)}" style="display:inline-block;padding:12px 24px;border-radius:999px;background:#1d1d1f;color:#ffffff;text-decoration:none;font-weight:600;">${escapeHtml(spec.cta.label)}</a></p>`;
  }

  const text = [
    spec.heading,
    '',
    intro,
    '',
    ...spec.rows.map(([k, v]) => `${k}: ${v}`),
    ...(link ? ['', `${spec.cta!.label}: ${link}`] : []),
    '',
    FOOTER,
    '',
  ].join('\n');

  return {
    subject: spec.subject,
    heading: spec.heading,
    html: layout(spec.heading, intro, inner, FOOTER),
    text,
  };
}
