import { Link } from 'react-router-dom';
import { Topbar } from '../../components/Topbar';
import { IdentityCardEditor } from '../../components/IdentityCardEditor';
import { IconCalendar } from '../../components/icons';
import { useApp } from '../../context/AppContext';

export function IdentityCardPage() {
  const { user } = useApp();

  if (!user) {
    return (
      <>
        <Topbar title="Identity Card" back="/me" showCoin={false} />
        <div className="pad form-narrow">
          <div className="card center">
            <p>เข้าสู่ระบบก่อน</p>
            <Link to="/auth/login?next=/me/identity" className="btn btn-primary">เข้าสู่ระบบ</Link>
          </div>
        </div>
      </>
    );
  }

  return (
    <>
      <Topbar title="Reader Identity Card" back="/me" showCoin={false} />
      <div className="pad collection-page">
        <div className="card pad muted">
          ค่าเริ่มต้น Private · ไม่เปิดเผย Wallet / ยอดเติมเงิน / ความสนใจที่อ่อนไหวโดยอัตโนมัติ · Identity เป็นคำอธิบาย ไม่ใช่ Level
        </div>

        <IdentityCardEditor kind="reader" fallbackName={user.display_name || undefined} />

        <Link to="/me/wrapped" className="btn btn-ghost">
          <IconCalendar size={16} /><span>Reading Wrapped</span>
        </Link>
      </div>
    </>
  );
}
