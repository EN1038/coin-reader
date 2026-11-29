import { Link } from 'react-router-dom';
import { PRODUCT_NAME } from '../lib/brand';
import { BrandLogo, BrandMascot } from './BrandAssets';

const YEAR = new Date().getFullYear();

export function SiteFooter() {
  return (
    <footer className="site-footer">
      <div className="site-footer-inner">
        <div className="site-footer-brand">
          <Link to="/" className="site-footer-logo" aria-label={PRODUCT_NAME}>
            <BrandMascot size="sm" className="footer-mascot" />
            <BrandLogo variant="topbar" size="md" className="site-footer-logo-img" />
          </Link>
          <p className="site-footer-tagline">
            แพลตฟอร์มอ่านคอมิก · ปลดล็อกตอนด้วย Gold · Creator รับรายได้เป็น Diamond
          </p>
        </div>

        <nav className="site-footer-cols" aria-label="ลิงก์ท้ายเว็บ">
          <div className="site-footer-col">
            <h3>สำรวจ</h3>
            <Link to="/">หน้าแรก</Link>
            <Link to="/discover">ค้นพบ</Link>
            <Link to="/ranking">อันดับ</Link>
            <Link to="/library">คอลเลกชัน</Link>
          </div>
          <div className="site-footer-col">
            <h3>ช่วยเหลือ</h3>
            <Link to="/help">ศูนย์ช่วยเหลือ</Link>
            <Link to="/help/report">รายงานปัญหา</Link>
            <Link to="/legal/takedown">แจ้งละเมิด</Link>
            <Link to="/writer">เปิดรับ Creator</Link>
          </div>
          <div className="site-footer-col">
            <h3>กฎหมาย</h3>
            <Link to="/legal/tos">ข้อกำหนดการใช้</Link>
            <Link to="/legal/privacy">ความเป็นส่วนตัว</Link>
            <Link to="/legal/coins">นโยบายเหรียญ</Link>
          </div>
        </nav>
      </div>

      <div className="site-footer-bottom">
        <p className="site-footer-copy">© {YEAR} {PRODUCT_NAME}</p>
      </div>
    </footer>
  );
}
