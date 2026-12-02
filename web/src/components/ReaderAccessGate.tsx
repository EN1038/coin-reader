import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import type { Chapter, Work } from '../lib/types';
import { seriesPathFor } from '../lib/access';
import { ERRORS } from '../lib/errors';

export type ReaderGateKind =
  | 'need_login'
  | 'need_unlock'
  | 'need_phone'
  | 'country_blocked'
  /** Auto-unlock on, but Gold not enough for this chapter */
  | 'need_coins'
  /** Auto-unlock total limit reached */
  | 'auto_limit'
  | 'error';

type Props = {
  kind: ReaderGateKind;
  work: Work | null;
  chapter: Chapter | null;
  message?: string;
  readerClass: string;
  /** Extra control under the buttons (e.g. auto-unlock toggle) */
  extra?: ReactNode;
};

const TITLE: Record<ReaderGateKind, string> = {
  need_login: 'ต้องสมัครหรือเข้าสู่ระบบ',
  need_unlock: 'ตอนนี้ต้องใช้ Gold',
  need_phone: 'ต้องยืนยันเบอร์มือถือ',
  country_blocked: 'ไม่สามารถเข้าถึงเนื้อหานี้ได้',
  need_coins: 'Gold ไม่พอ',
  auto_limit: 'วงเงินปลดล็อกอัตโนมัติหมดแล้ว',
  error: 'อ่านไม่ได้',
};

const DEFAULT_BODY: Record<ReaderGateKind, string> = {
  need_login: 'ตอนฟรีอ่านได้โดยไม่สมัคร · ตอนเสียเหรียญต้องเข้าสู่ระบบก่อนจึงจะปลดล็อกได้',
  need_unlock: 'บัญชีนี้ยังไม่ได้ปลดล็อกตอนนี้ — กลับไปหน้าเรื่องเพื่อใช้ Gold',
  need_phone: 'Creator กำหนดให้นักอ่านยืนยันเบอร์ก่อนเข้าอ่าน — กลับไปหน้าเรื่องเพื่อยืนยัน',
  country_blocked: ERRORS['PERM-009'].th,
  need_coins: 'ยอด Gold ไม่พอสำหรับตอนนี้ — เติม Gold แล้วกลับมาอ่านต่อได้',
  auto_limit: 'ถึงวงเงินปลดล็อกอัตโนมัติที่ตั้งไว้แล้ว — ปิดแล้วเปิดใหม่เพื่อตั้งวงเงินใหม่',
  error: 'อาจยังไม่ได้ปลดล็อกหรือโหลดไม่สำเร็จ',
};

export function ReaderAccessGate({ kind, work, chapter, message, readerClass, extra }: Props) {
  const seriesHref = work ? seriesPathFor(work) : '/';
  const loginNext = work
    ? `/auth/login?next=${encodeURIComponent(seriesPathFor(work))}`
    : '/auth/login';

  const title = TITLE[kind];
  const body = message ?? DEFAULT_BODY[kind];
  const isCoinsGate = kind === 'need_coins' || kind === 'auto_limit';

  return (
    <div className={`${readerClass} reader-shell`} style={{ padding: 24 }}>
      <h1 style={{ fontSize: 18, marginBottom: 8 }}>{title}</h1>
      {chapter && (
        <p className="muted" style={{ fontSize: 13, marginBottom: 8 }}>
          ตอนที่ {chapter.number} · {chapter.title}
          {chapter.pricing === 'coin' && chapter.coin_price > 0 ? ` · ${chapter.coin_price} Gold` : ''}
        </p>
      )}
      <p style={{ marginBottom: 20, lineHeight: 1.55 }}>{body}</p>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8, maxWidth: 280 }}>
        {kind === 'need_login' && (
          <>
            <Link className="btn btn-primary btn-block" to={loginNext}>เข้าสู่ระบบ</Link>
            <Link className="btn btn-ghost btn-block" to="/auth/signup">สมัครสมาชิก</Link>
          </>
        )}
        {(kind === 'need_unlock' || kind === 'need_phone') && work && (
          <Link className="btn btn-primary btn-block" to={seriesHref}>ไปที่หน้าเรื่อง</Link>
        )}
        {kind === 'need_coins' && (
          <Link className="btn btn-coin btn-block" to="/wallet/topup">เติม Gold</Link>
        )}
        {extra}
        <Link className="btn btn-ghost btn-block" to={seriesHref}>
          {isCoinsGate ? 'ปิด' : work ? 'กลับหน้าเรื่อง' : 'กลับหน้าแรก'}
        </Link>
      </div>
    </div>
  );
}
