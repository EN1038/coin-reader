import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Topbar } from '../components/Topbar';
import { MockBanner } from '../components/MockBanner';
import { useApp } from '../context/AppContext';
import { api, isMockMode } from '../lib/supabase';
import { mockDb } from '../lib/mock/store';
import { hasRealEmail } from '../lib/realEmail';
import { toast } from '../components/Toast';
import { appErr, notifyCode, notifyError } from '../lib/errors';

const CATEGORIES = ['อ่าน / ปลดล็อก', 'เนื้อหา / ลิขสิทธิ์', 'เติมเหรียญ', 'บัญชี', 'อื่น ๆ'] as const;

export function ReportPage() {
  const { user, isMock } = useApp();
  const nav = useNavigate();
  const [sp] = useSearchParams();
  const [category, setCategory] = useState<string>(CATEGORIES[0]);
  const [subject, setSubject] = useState('');
  const [detail, setDetail] = useState('');
  const [email, setEmail] = useState(
    user?.email
      ? (hasRealEmail(user.email) ? user.email : '')
      : (isMock ? 'demo@example.com' : ''),
  );
  const [busy, setBusy] = useState(false);
  const [doneId, setDoneId] = useState<string | null>(null);

  useEffect(() => {
    const title = (sp.get('title') || '').trim();
    const chapter = (sp.get('chapter') || '').trim();
    const work = (sp.get('work') || '').trim();
    if (!title && !work && !chapter) return;
    setCategory('เนื้อหา / ลิขสิทธิ์');
    setSubject(
      chapter
        ? `รายงานตอนที่ ${chapter}${title ? ` · ${title}` : ''}`
        : title
          ? `รายงานเรื่อง · ${title}`
          : 'รายงานปัญหาจากหน้าอ่าน',
    );
    setDetail(
      [
        title ? `เรื่อง: ${title}` : null,
        work ? `ลิงก์เรื่อง: /works/${work}` : null,
        chapter ? `ตอนที่: ${chapter}` : null,
        '',
        'รายละเอียดปัญหา:',
        '',
      ].filter((line) => line !== null).join('\n'),
    );
  }, [sp]);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    const blob = `${subject} ${detail}`;
    if (/คืนเหรียญ|คืนเงิน|refund|แลกเงินสด/i.test(blob)) {
      notifyCode('VAL-106');
      return;
    }
    if (!isMockMode && !user) {
      notifyCode('AUTH-003');
      nav('/auth/login?next=/help/report');
      return;
    }
    setBusy(true);
    try {
      let id: string;
      if (isMockMode) {
        id = mockDb.submitHelpReport({ category, subject, detail, email }).id;
      } else if (api.submitHelpReport) {
        id = (await api.submitHelpReport({ category, subject, detail, email })).id;
      } else {
        throw appErr('SYS-015');
      }
      setDoneId(id);
      setSubject('');
      setDetail('');
      toast.ok('รับรายงานแล้ว');
    } catch (err) {
      notifyError(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Topbar title="รายงานปัญหา" back="/help" showCoin={false} />
      {isMock && (
        <div className="pad" style={{ paddingBottom: 0 }}>
          <MockBanner>บันทึกใน mock store · ไม่ส่งอีเมลจริง</MockBanner>
        </div>
      )}
      <div style={{ padding: '12px 16px' }}>
        <div
          className="card"
          style={{
            background: 'var(--danger-bg)',
            borderColor: '#F0C8D0',
            fontSize: 12,
            color: 'var(--danger)',
            lineHeight: 1.55,
          }}
        >
          <strong>ไม่ใช่แบบฟอร์มคืนเหรียญ</strong> — ส่งรายงานแล้วทีมจะตรวจสอบการใช้งานเท่านั้น เหรียญคืน/แลกเงินสดไม่ได้
        </div>
      </div>

      {doneId ? (
        <div className="pad form-narrow">
          <div className="card">
            <p style={{ fontWeight: 700, marginBottom: 6 }}>รับรายงานแล้ว</p>
            <p className="muted" style={{ fontSize: 14 }}>
              รหัสอ้างอิง: <code>{doneId}</code>
            </p>
            <Link to="/help" className="btn btn-primary btn-block mt-3">กลับศูนย์ช่วยเหลือ</Link>
            <button type="button" className="btn btn-ghost btn-block mt-2" onClick={() => setDoneId(null)}>
              ส่งอีกครั้ง
            </button>
          </div>
        </div>
      ) : (
        <form onSubmit={(e) => { void onSubmit(e); }} className="pad" style={{ paddingTop: 0 }}>
          <div className="field">
            <label>ประเภทปัญหา</label>
            <div className="report-chips">
              {CATEGORIES.map((c) => (
                <button
                  key={c}
                  type="button"
                  className={category === c ? 'on' : undefined}
                  onClick={() => setCategory(c)}
                >
                  {c}
                </button>
              ))}
            </div>
          </div>
          <div className="field">
            <label htmlFor="rep-subject">หัวข้อ</label>
            <input
              id="rep-subject"
              required
              placeholder="เช่น ปลดล็อกแล้วเปิดตอนไม่ได้"
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
            />
          </div>
          <div className="field">
            <label htmlFor="rep-detail">รายละเอียด</label>
            <textarea
              id="rep-detail"
              required
              placeholder="บอกชื่อเรื่อง ตอน เวลาที่เกิด และสิ่งที่เห็นบนจอ"
              value={detail}
              onChange={(e) => setDetail(e.target.value)}
              style={{ minHeight: 110, padding: '12px 14px', resize: 'none' }}
            />
            <div className="hint">อย่าใส่รหัสผ่าน · หมายเลขบัตร · หรือเลขบัญชีเต็ม</div>
          </div>
          <div className="field">
            <label htmlFor="rep-email">อีเมลติดต่อกลับ</label>
            <input
              id="rep-email"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </div>
          <button type="submit" className="btn btn-primary btn-block" disabled={busy} style={{ marginTop: 8 }}>
            {busy ? 'กำลังส่ง…' : 'ส่งรายงาน'}
          </button>
          <p style={{ textAlign: 'center', marginTop: 14, fontSize: 12, color: 'var(--text-muted)', lineHeight: 1.5 }}>
            ต้องการแจ้งละเมิดลิขสิทธิ์? ใช้{' '}
            <Link to="/legal/takedown" style={{ color: 'var(--primary)', fontWeight: 600 }}>ฟอร์ม takedown</Link>
          </p>
        </form>
      )}
    </>
  );
}
