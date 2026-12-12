import { type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Topbar } from '../components/Topbar';
import { Badge } from '../components/Badge';
import { IconChevronRight } from '../components/icons';
import { CONTACT_EMAIL } from '../lib/brand';

const FAQS: { q: string; a: ReactNode; open?: boolean }[] = [
  {
    q: 'Gold กับ Diamond ต่างกันอย่างไร',
    a: (
      <>
        <strong style={{ color: 'var(--text)' }}>Gold</strong> สำหรับนักอ่าน (เติมเงิน → ซื้อตอน) คืนเงินสดไม่ได้
        · <strong style={{ color: 'var(--text)' }}>Diamond</strong> สำหรับ Creator (รายได้หลังหักคอม) ถอนธนาคารได้ทันทีเมื่อมียอด หรือแลกเป็น Gold 1:1 ·{' '}
        <Link to="/legal/coins" style={{ color: 'var(--primary)', fontWeight: 600 }}>นโยบายเหรียญ</Link>
      </>
    ),
    open: true,
  },
  {
    q: 'เติม Gold แล้วไม่เข้า',
    a: 'ใน MVP การเติมเป็นระบบ mock — รีเฟรชหน้ากระเป๋าหรือเข้าสู่ระบบใหม่ หากยังไม่เข้า ให้รายงานปัญหาที่หน้าแยก',
  },
  {
    q: 'ขอคืน Gold ได้ไหม',
    a: (
      <>
        <strong style={{ color: 'var(--text)' }}>ไม่ได้</strong> — Gold ที่เติมหรือใช้แล้วคืนเป็นเงินสดไม่ได้ ไม่โอนให้ผู้อื่น ตามนโยบาย ·{' '}
        <Link to="/legal/coins" style={{ color: 'var(--primary)', fontWeight: 600 }}>นโยบายเหรียญ</Link>
      </>
    ),
  },
  {
    q: 'Creator ถอน Diamond ได้อย่างไร',
    a: (
      <>
        ที่เมนู Creator → รายได้/ถอน ขอถอนธนาคารได้ทันทีเมื่อมียอด (ไม่มี hold / ไม่มีขั้นต่ำพิเศษ) หรือแลกเป็น Gold อัตรา 1:1 · โหมดเดโมเป็นการจำลอง ไม่โอนเงินจริง
      </>
    ),
  },
  {
    q: 'ปลดล็อกแล้วอ่านไม่ได้',
    a: 'ตรวจว่าเข้าสู่ระบบด้วยบัญชีที่ปลดล็อก · เปิดตอนจากหน้าเรื่องอีกครั้ง · หากยังไม่ได้ ให้รายงานพร้อมชื่อเรื่องและตอน',
  },
  {
    q: 'เข้าสู่ระบบไม่ได้ — ครบ 5 อุปกรณ์?',
    a: (
      <>
        บัญชีหนึ่งเข้าได้สูงสุด 5 เครื่อง · เครื่องที่ 6 จะเข้าสู่ระบบไม่ได้ และไม่สามารถลบเครื่องทีละเครื่องได้
        · หากต้องการออกจากเครื่องอื่น ให้กด “รีเซ็ตทุกอุปกรณ์” จากหนึ่งในเครื่องทั้ง 5 ได้ 1 ครั้งทุก 90 วัน
        · หากทั้ง 5 เครื่องใช้งานไม่ได้แล้ว ให้ติดต่อแอดมินเพื่อยืนยันตัวตน · จัดการรายการได้ที่{' '}
        <Link to="/me/settings/devices" style={{ color: 'var(--primary)', fontWeight: 600 }}>ตั้งค่า → อุปกรณ์ที่เข้าสู่ระบบ</Link>
      </>
    ),
  },
  {
    q: 'เนื้อหาละเมิดลิขสิทธิ์?',
    a: (
      <>
        ใช้แบบฟอร์ม{' '}
        <Link to="/legal/takedown" style={{ color: 'var(--primary)', fontWeight: 600 }}>แจ้งละเมิดลิขสิทธิ์</Link>
        {' '}— ไม่ใช่ช่องคืน Gold ผู้อ่าน
      </>
    ),
  },
];

const ACTIONS: { to: string; title: string; hint: string }[] = [
  { to: '/guide', title: 'คู่มือการใช้งาน', hint: 'วิธีใช้แพลตฟอร์ม' },
  { to: '/help/report', title: 'รายงานปัญหา', hint: 'บั๊ก · อ่านไม่ได้' },
  { to: '/legal/takedown', title: 'แจ้งละเมิดลิขสิทธิ์', hint: 'ฟอร์ม takedown' },
  { to: '/legal/coins', title: 'นโยบายเหรียญ', hint: 'Gold / Diamond' },
];

export function HelpPage() {
  return (
    <>
      <Topbar title="ศูนย์ช่วยเหลือ" back="/" showCoin={false} />
      <h1 style={{ margin: '20px 16px 4px', fontSize: 24 }}>ศูนย์ช่วยเหลือ Stock Comic</h1>
      <div style={{ padding: '10px 16px' }}>
        <div
          className="card"
          style={{
            background: 'var(--note-bg)',
            borderColor: '#E8D9B8',
            fontSize: 12,
            color: 'var(--note)',
            lineHeight: 1.5,
            padding: 12,
          }}
        >
          <strong>Gold คืนเงินสดไม่ได้</strong> · Diamond ถอนได้ตามเงื่อนไข Creator · ดู{' '}
          <Link to="/legal/coins" style={{ color: 'var(--note)', textDecoration: 'underline' }}>นโยบายเหรียญ</Link>
        </div>
      </div>

      <div className="sec" style={{ paddingTop: 0, paddingBottom: 6 }}>
        <h2 style={{ fontSize: 16 }}>คำถามที่พบบ่อย</h2>
        <Badge kind="ex">ตัวอย่าง</Badge>
      </div>

      {FAQS.map((f) => (
        <details key={f.q} className="faq" open={f.open}>
          <summary>
            <span className="faq-q">{f.q}</span>
            <IconChevronRight size={18} className="faq-chev" />
          </summary>
          <div className="body">{f.a}</div>
        </details>
      ))}

      <div className="sec" style={{ paddingBottom: 6 }}>
        <h2 style={{ fontSize: 16 }}>ดำเนินการ</h2>
      </div>
      <div className="help-links">
        {ACTIONS.map((a) => (
          <Link key={a.to} to={a.to} className="help-link">
            <span className="help-link-copy">
              <strong>{a.title}</strong>
              <small>{a.hint}</small>
            </span>
            <IconChevronRight size={18} className="help-link-ic" />
          </Link>
        ))}
      </div>

      <p className="muted" style={{ padding: '16px 16px 28px', fontSize: 13, margin: 0 }}>
        ติดต่อเรา:{' '}
        <a href={`mailto:${CONTACT_EMAIL}`} style={{ color: 'var(--primary)', fontWeight: 600 }}>
          {CONTACT_EMAIL}
        </a>
      </p>
    </>
  );
}

