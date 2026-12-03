import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Checkbox } from '../components/Checkbox';
import { MockBanner } from '../components/MockBanner';
import { toast } from '../components/Toast';
import { Topbar } from '../components/Topbar';
import { useApp } from '../context/AppContext';
import {
  COPYRIGHT_CONTACT_PLACEHOLDER,
  copyrightContactIsPlaceholder,
  type CopyrightContact,
} from '../lib/copyrightContact';
import { appErr, notifyError } from '../lib/errors';
import { hasRealEmail } from '../lib/realEmail';
import { takedownNoticeError } from '../lib/takedownNotice';
import { api, isMockMode } from '../lib/supabase';
import { mockDb } from '../lib/mock/store';

export function LegalTakedownPage() {
  const { user, isMock } = useApp();
  const [name, setName] = useState('');
  const [email, setEmail] = useState(hasRealEmail(user?.email) ? (user?.email ?? '') : '');
  const [contact, setContact] = useState<CopyrightContact>(COPYRIGHT_CONTACT_PLACEHOLDER);
  const [phone, setPhone] = useState('');
  const [workUrl, setWorkUrl] = useState('');
  const [detail, setDetail] = useState('');
  const [evidence, setEvidence] = useState('');
  const [sworn, setSworn] = useState(false);
  const [busy, setBusy] = useState(false);
  const [doneId, setDoneId] = useState<string | null>(null);

  useEffect(() => {
    if (hasRealEmail(user?.email)) setEmail((prev) => prev || (user?.email ?? ''));
  }, [user?.email]);

  useEffect(() => {
    let alive = true;
    void api.getCopyrightContact?.()
      .then((row) => {
        if (alive && row) setContact(row);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    const problem = takedownNoticeError({
      reporter_name: name,
      reporter_email: email,
      reporter_phone: phone,
      work_url: workUrl,
      detail,
      evidence,
      sworn,
    });
    if (problem) {
      notifyError(problem, { scope: 'takedown' });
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
        throw appErr('SYS-015');
      }
      setDoneId(id);
      toast.ok('รับคำขอ takedown แล้ว');
    } catch (err) {
      notifyError(err, { scope: 'takedown' });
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
          แจ้งละเมิดลิขสิทธิ์ได้โดยไม่ต้องสมัครบัญชี · ทีมจะตรวจตามคิว ·{' '}
          <strong>ไม่คืนเหรียญ</strong> เมื่อเรื่องถูกนำออกตามนโยบาย
        </div>
      </div>
      <div style={{ padding: '12px 16px 0' }}>
        <section className="card" aria-label="ผู้รับแจ้งละเมิดลิขสิทธิ์">
          <h2 style={{ fontSize: 16, marginBottom: 8 }}>ผู้รับแจ้งละเมิดลิขสิทธิ์ (มาตรา 43/4(3))</h2>
          {copyrightContactIsPlaceholder(contact) && (
            <p className="muted" style={{ fontSize: 12, marginBottom: 8 }}>
              ช่องทางด้านล่างยังเป็นค่าตัวอย่าง ต้องให้ผู้ดูแลระบบกรอกข้อมูลจริงก่อนเปิดให้บริการ
            </p>
          )}
          <dl style={{ display: 'grid', gap: 8, margin: 0, fontSize: 14 }}>
            <div>
              <dt className="muted" style={{ fontSize: 12 }}>ชื่อผู้ให้บริการ / ผู้รับมอบหมาย</dt>
              <dd style={{ margin: 0 }}>{contact.agent_name}</dd>
            </div>
            <div>
              <dt className="muted" style={{ fontSize: 12 }}>ที่อยู่</dt>
              <dd style={{ margin: 0 }}>{contact.address}</dd>
            </div>
            <div>
              <dt className="muted" style={{ fontSize: 12 }}>หมายเลขโทรศัพท์</dt>
              <dd style={{ margin: 0 }}>{contact.phone}</dd>
            </div>
            <div>
              <dt className="muted" style={{ fontSize: 12 }}>อีเมลรับแจ้งละเมิดลิขสิทธิ์</dt>
              <dd style={{ margin: 0 }}>{contact.email}</dd>
            </div>
          </dl>
        </section>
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
            {user ? (
              <p className="muted" style={{ fontSize: 12, margin: '4px 0 0' }}>
                ส่งในนามบัญชีที่เข้าสู่ระบบ อีเมลถูกเติมให้แล้วและแก้ไขได้
              </p>
            ) : (
              <p className="muted" style={{ fontSize: 12, margin: '4px 0 0' }}>
                ไม่ต้องเข้าสู่ระบบ ระบุชื่อและอีเมลที่ติดต่อกลับได้
              </p>
            )}
          </div>
          <div className="field">
            <label htmlFor="td-name">ชื่อ-นามสกุล / นิติบุคคล</label>
            <input id="td-name" required placeholder="ชื่อตามบัตรหรือเอกสารสิทธิ" value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="td-email">อีเมลติดต่อ</label>
            <input id="td-email" type="email" required placeholder="you@email.com" value={email} onChange={(e) => setEmail(e.target.value)} />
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
            ข้าพเจ้าเป็นเจ้าของลิขสิทธิ์หรือผู้ได้รับมอบอำนาจ แจ้งโดยสุจริตว่าข้อมูลนี้ถูกต้องตามที่รู้ และยินยอมรับผิดหากคำแจ้งเป็นเท็จ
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
