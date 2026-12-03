import { Link } from 'react-router-dom';
import { IconMail, IconWarning } from './icons';
import { useApp } from '../context/AppContext';
import { hasRealEmail } from '../lib/realEmail';

/** แจ้งบัญชีที่สมัครด้วย LINE ว่าต้องผูกอีเมลจริงก่อนถอนเงิน/สมัคร Creator (ฐานข้อมูลบังคับซ้ำอีกชั้น) */
export function RealEmailNotice({ className }: { className?: string }) {
  const { user } = useApp();
  if (!user || hasRealEmail(user.email)) return null;
  return (
    <div
      className={['card', className].filter(Boolean).join(' ')}
      role="alert"
      style={{ padding: 14, display: 'grid', gap: 10 }}
    >
      <div style={{ display: 'flex', gap: 8, alignItems: 'flex-start' }}>
        <IconWarning size={18} />
        <p style={{ margin: 0, fontSize: 13, lineHeight: 1.7 }}>
          บัญชีนี้สมัครด้วย LINE และ<strong>ยังไม่ได้ผูกอีเมลจริง</strong>
          {' '}ต้องผูกและยืนยันอีเมลก่อนจึงจะทำรายการนี้ได้
        </p>
      </div>
      <Link to="/me/settings/line" className="btn btn-primary btn-block" style={{ gap: 8 }}>
        <IconMail size={16} />
        <span>ผูกอีเมล</span>
      </Link>
    </div>
  );
}
