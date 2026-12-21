import { Link } from 'react-router-dom';
import { CONTACT_EMAIL, LEGAL_ENTITY_NAME, PRODUCT_NAME } from '../lib/brand';
import { BrandLogo } from './BrandAssets';
import { activeContactLinks, SITE_CONTACT_META } from '../lib/siteContactLinks';
import { useSiteContactLinks } from '../lib/useSiteContactLinks';
import type { SiteContactKey } from '../lib/types';
import { IconBook, IconFacebook, IconLine, IconSocialX } from './icons';
import { InstallAppButton } from './InstallAppButton';

const SOCIAL_ICON: Record<SiteContactKey, typeof IconLine> = {
  facebook: IconFacebook,
  line: IconLine,
  x: IconSocialX,
};

export function SiteFooter() {
  const contact = useSiteContactLinks();
  const socials = contact ? activeContactLinks(contact) : [];
  return (
    <footer className="site-footer">
      <div className="site-footer-inner">
        <div className="site-footer-brand">
          <Link to="/" className="site-footer-logo" aria-label={PRODUCT_NAME}>
            <BrandLogo variant="topbar" size="md" className="site-footer-logo-img" />
          </Link>
          <p className="site-footer-tagline">
            แพลตฟอร์มอ่านคอมมิค · ปลดล็อกตอนด้วย Gold · Creator รับรายได้เป็น Diamond
          </p>
          <div className="site-footer-actions">
            <Link to="/guide" className="site-footer-guide">
              <IconBook size={16} />
              <span>คู่มือการใช้งาน</span>
            </Link>
            <InstallAppButton variant="footer" />
          </div>
          {socials.length > 0 ? (
            <div className="site-footer-social" role="list" aria-label="ช่องทางติดต่อ">
              {socials.map((s) => {
                const Icon = SOCIAL_ICON[s.key];
                const label = SITE_CONTACT_META.find((m) => m.key === s.key)?.label ?? s.key;
                return (
                  <a
                    key={s.key}
                    role="listitem"
                    className="site-footer-social-link"
                    href={s.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={`${label} ของ ${PRODUCT_NAME}`}
                    title={label}
                  >
                    <Icon size={40} />
                  </a>
                );
              })}
            </div>
          ) : null}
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
            <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>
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
        <p className="site-footer-copy">© 2026 {LEGAL_ENTITY_NAME}</p>
      </div>
    </footer>
  );
}
