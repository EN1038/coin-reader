import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Badge } from '../components/Badge';
import { Checkbox } from '../components/Checkbox';
import { MockBanner } from '../components/MockBanner';
import { toast } from '../components/Toast';
import { Topbar } from '../components/Topbar';
import { useApp, errMessage } from '../context/AppContext';
import { api, isMockMode } from '../lib/supabase';
import { mockDb } from '../lib/mock/store';

export function LegalTakedownPage() {
  const { user, isMock } = useApp();
  const nav = useNavigate();
  const [name, setName] = useState('');
  const [email, setEmail] = useState(user?.email ?? '');
  const [phone, setPhone] = useState('');
  const [workUrl, setWorkUrl] = useState('');
  const [detail, setDetail] = useState('');
  const [evidence, setEvidence] = useState('');
  const [sworn, setSworn] = useState(false);
  const [busy, setBusy] = useState(false);
  const [doneId, setDoneId] = useState<string | null>(null);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!sworn) {
      toast.error('กรุณายืนยันคำรับรองก่อนส่ง');
      return;
    }
    if (!isMockMode && !user) {
      toast.error('กรุณาเข้าสู่ระบบก่อนส่งคำขอ');
      nav('/auth/login?next=/legal/takedown');
      return;
    }
    if (detail.trim().length < 20) {
      toast.error('คำอธิบายต้องยาวอย่างน้อย 20 ตัวอักษร');
      return;
    }
    setBusy(true);
    try {
      let id: string;
      if (isMockMode) {
        id = mockDb.submitTakedown({
          reporter_name: name,
          reporter_email: email,
          reporter_phone: phone,
          work_url: workUrl,
          detail,
          evidence,
          sworn: true,
        }).id;
      } else if (api.submitTakedown) {
        id = (await api.submitTakedown({
          reporter_name: name,
          reporter_email: email,
          reporter_phone: phone,
          work_url: workUrl,
          detail,
          evidence,
        })).id;
      } else {
        throw new Error('ไม่รองรับ');
      }
      setDoneId(id);
      toast.ok('รับคำขอ takedown แล้ว');
    } catch (err) {
      toast.error(errMessage(err) || 'บันทึกไม่สำเร็จ');
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Topbar title="แจ้งละเมิดลิขสิทธิ์" back="/help" showCoin={false} />
      {isMock && (
        <div className="pad" style={{ paddingBottom: 0 }}>
          <MockBanner>เก็บใน takedownRequests (mock)</MockBanner>
        </div>
      )}
      <div style={{ padding: '12px 16px 0' }}>
        <div
          className="card"
          style={{
            background: 'var(--note-bg)',
            borderColor: '#E8D9B8',
            fontSize: 12,
            color: 'var(--note)',
            lineHeight: 1.55,
          }}
        >
          แบบฟอร์ม notice-and-takedown · ทีมจะตรวจตามคิวแอดมิน ·{' '}
          <strong>ไม่คืนเหรียญ</strong> เมื่อเรื่องถูกนำออกตามนโยบาย
        </div>
      </div>

      {doneId ? (
        <div className="pad form-narrow">
          <div className="card">
            <p style={{ fontWeight: 700, marginBottom: 8 }}>รับคำขอแล้ว</p>
            <p className="muted" style={{ fontSize: 14 }}>
              รหัสอ้างอิง: <code>{doneId}</code> · สถานะ: ได้รับเรื่อง
            </p>
            <Link to="/help" className="btn btn-ghost btn-block mt-3">กลับศูนย์ช่วยเหลือ</Link>
          </div>
        </div>
      ) : (
        <form onSubmit={(e) => { void onSubmit(e); }} className="pad" style={{ paddingTop: 0 }}>
          <div className="sec" style={{ paddingLeft: 0, paddingRight: 0 }}>
            <h2 style={{ fontSize: 16 }}>1. ผู้แจ้ง</h2>
            {!isMock && !user && <Badge kind="note">ต้องเข้าสู่ระบบ</Badge>}
          </div>
          <div className="field">
            <label htmlFor="td-name">ชื่อ-นามสกุล / นิติบุคคล</label>
            <input id="td-name" required placeholder="ชื่อตามบัตรหรือเอกสารสิทธิ" value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="td-email">อีเมลติดต่อ</label>
            <input id="td-email" type="email" required placeholder="rights@example.com" value={email} onChange={(e) => setEmail(e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="td-phone">โทรศัพท์ (ถ้ามี)</label>
            <input id="td-phone" type="tel" placeholder="0xx-xxx-xxxx" value={phone} onChange={(e) => setPhone(e.target.value)} />
          </div>

          <div className="sec" style={{ paddingLeft: 0, paddingRight: 0 }}>
            <h2 style={{ fontSize: 16 }}>2. เนื้อหาที่อ้างว่าละเมิด</h2>
          </div>
          <div className="field">
            <label htmlFor="td-url">URL หรือ slug เรื่อง/ตอน</label>
            <input id="td-url" required placeholder="https://…/works/… หรือชื่อ slug" value={workUrl} onChange={(e) => setWorkUrl(e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="td-detail">คำอธิบายสั้น ๆ</label>
            <textarea
              id="td-detail"
              required
              minLength={20}
              placeholder="ระบุงานต้นฉบับและส่วนที่ถูกใช้โดยไม่ได้รับอนุญาต (อย่างน้อย 20 ตัวอักษร)"
              value={detail}
              onChange={(e) => setDetail(e.target.value)}
              style={{ minHeight: 72, padding: '12px 14px', resize: 'none' }}
            />
          </div>
          <div className="field">
            <label htmlFor="td-ev">หลักฐาน (ลิงก์ / คำอธิบาย)</label>
            <textarea
              id="td-ev"
              placeholder="ลิงก์ต้นฉบับ เลขจดทะเบียน หรือไฟล์อ้างอิง"
              value={evidence}
              onChange={(e) => setEvidence(e.target.value)}
              style={{ minHeight: 72, padding: '12px 14px', resize: 'none' }}
            />
          </div>

          <div className="sec" style={{ paddingLeft: 0, paddingRight: 0 }}>
            <h2 style={{ fontSize: 16 }}>3. คำรับรอง</h2>
          </div>
          <Checkbox
            checked={sworn}
            onChange={setSworn}
            className="writer-terms auth-adult-check"
            aria-label="คำรับรองเจ้าของลิขสิทธิ์"
          >
            ข้าพเจ้าเป็นเจ้าของลิขสิทธิ์หรือตัวแทนที่ได้รับมอบอำนาจ และข้อมูลที่ยื่นเป็นจริงตามที่รู้ หากเป็นเท็จข้าพเจ้ายินยอมรับผิดตามกฎหมาย
          </Checkbox>
          <button type="submit" className="btn btn-primary btn-block" disabled={busy || !sworn}>
            {busy ? 'กำลังส่ง…' : 'ส่งคำขอ takedown'}
          </button>
          <p className="hint" style={{ textAlign: 'center', marginTop: 12 }}>
            ทีมจะระงับ/ตรวจตามคิวแอดมิน · ไม่ใช่ช่องคืนเหรียญผู้อ่าน ·{' '}
            <Link to="/legal/coins" style={{ color: 'var(--primary)' }}>นโยบายเหรียญ</Link>
          </p>
        </form>
      )}
    </>
  );
}
