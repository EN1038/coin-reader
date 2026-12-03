import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Topbar } from '../components/Topbar';
import { Badge } from '../components/Badge';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { LineLoginButton, loadLinePublicConfig } from '../components/LineLoginButton';
import { PageLoading } from '../components/PageLoading';
import { TextInput } from '../components/TextInput';
import { IconCheck, IconExternalLink, IconLine, IconMail, IconWarning } from '../components/icons';
import { toast } from '../components/Toast';
import { useApp } from '../context/AppContext';
import { notifyCode, notifyError } from '../lib/errors';
import { hasRealEmail } from '../lib/realEmail';
import { api } from '../lib/supabase';
import type { LinePublicConfig, MyLineIdentity } from '../lib/api';

const when = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('th-TH') : '');

/** ตั้งค่า > LINE และอีเมล: เชื่อม/ปลด LINE และผูกอีเมลจริง (จำเป็นก่อนถอนเงินหรือสมัคร Creator) */
export function LineAccountPage() {
  const { user, applySession } = useApp();
  const [identity, setIdentity] = useState<MyLineIdentity | null>(null);
  const [cfg, setCfg] = useState<LinePublicConfig | null>(null);
  const [loading, setLoading] = useState(true);

  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [sentTo, setSentTo] = useState('');
  const [busy, setBusy] = useState(false);
  const [unlinking, setUnlinking] = useState(false);
  const [confirmUnlink, setConfirmUnlink] = useState(false);

  const load = useCallback(async () => {
    try {
      const [id, c] = await Promise.all([
        api.myLineIdentity ? api.myLineIdentity() : Promise.resolve(null),
        loadLinePublicConfig(),
      ]);
      setIdentity(id);
      setCfg(c);
    } catch (e) {
      notifyError(e);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (user) void load();
    else setLoading(false);
  }, [user?.id, load]);

  if (!user) {
    return (
      <>
        <Topbar title="LINE และอีเมล" back="/me/settings" showCoin={false} />
        <div className="pad form-narrow">
          <div className="card center">
            <p className="mb-3">กรุณาเข้าสู่ระบบก่อน</p>
            <Link to="/auth/login?next=/me/settings/line" className="btn btn-primary btn-block">เข้าสู่ระบบ</Link>
          </div>
        </div>
      </>
    );
  }

  if (loading) return <PageLoading />;

  const realEmail = hasRealEmail(user.email);

  async function sendCode(e: React.FormEvent) {
    e.preventDefault();
    if (!api.requestEmailBind) {
      notifyCode('SYS-015');
      return;
    }
    setBusy(true);
    try {
      await api.requestEmailBind(email);
      setSentTo(email.trim());
      setCode('');
      toast.ok(`ส่งรหัสไปที่ ${email.trim()} แล้ว (ใช้ได้ 10 นาที)`);
    } catch (err) {
      notifyError(err);
    } finally {
      setBusy(false);
    }
  }

  async function verify(e: React.FormEvent) {
    e.preventDefault();
    if (!api.verifyEmailBind) {
      notifyCode('SYS-015');
      return;
    }
    setBusy(true);
    try {
      const u = await api.verifyEmailBind(code);
      await applySession(u);
      setSentTo('');
      setEmail('');
      setCode('');
      toast.ok('ผูกอีเมลเรียบร้อยแล้ว');
      await load();
    } catch (err) {
      notifyError(err);
    } finally {
      setBusy(false);
    }
  }

  async function unlink() {
    if (!api.unlinkMyLine) return;
    setUnlinking(true);
    try {
      await api.unlinkMyLine();
      toast.ok('ปลดการเชื่อมต่อ LINE แล้ว');
      setConfirmUnlink(false);
      await load();
    } catch (err) {
      notifyError(err);
    } finally {
      setUnlinking(false);
    }
  }

  if (!api.myLineIdentity) {
    return (
      <>
        <Topbar title="LINE และอีเมล" back="/me/settings" showCoin={false} />
        <div className="pad form-narrow">
          <div className="card center muted">ส่วนนี้ใช้ได้เฉพาะโหมดใช้งานจริง</div>
        </div>
      </>
    );
  }

  return (
    <>
      <Topbar title="LINE และอีเมล" back="/me/settings" showCoin={false} />
      <div className="pad form-narrow">
        <div className="sec" style={{ paddingTop: 0, paddingLeft: 0 }}>
          <h2 style={{ fontSize: 15, color: 'var(--text-muted)', fontWeight: 500 }}>อีเมลของบัญชี</h2>
        </div>
        <div className="card" style={{ padding: 16, marginBottom: 16 }}>
          {realEmail ? (
            <div className="row-between" style={{ gap: 10, alignItems: 'center' }}>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontWeight: 600, wordBreak: 'break-all' }}>{user.email}</div>
                <div className="muted" style={{ fontSize: 12, marginTop: 2 }}>ถอนเงินและสมัคร Creator ได้</div>
              </div>
              <Badge kind="ok">
                <IconCheck size={12} />
                <span> ยืนยันแล้ว</span>
              </Badge>
            </div>
          ) : (
            <>
              <div style={{ display: 'flex', gap: 8, alignItems: 'flex-start', marginBottom: 12 }}>
                <IconWarning size={18} className="settings-row-ic" />
                <p className="muted" style={{ margin: 0, fontSize: 13, lineHeight: 1.7 }}>
                  บัญชีนี้สมัครด้วย LINE และ<strong>ยังไม่มีอีเมลจริง</strong>
                  {' '}ต้องผูกและยืนยันอีเมลก่อนจึงจะถอนเงินหรือสมัครเป็น Creator ได้
                  อีเมลนี้ใช้รับรหัสยืนยันและการแจ้งเตือนสำคัญด้วย
                </p>
              </div>

              {!sentTo ? (
                <form onSubmit={(e) => { void sendCode(e); }} style={{ display: 'grid', gap: 10 }}>
                  <TextInput
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="name@email.com"
                    autoComplete="email"
                    leadingIcon={<IconMail size={16} />}
                    aria-label="อีเมลที่จะผูก"
                  />
                  <button type="submit" className="btn btn-primary btn-block" disabled={busy || !email.trim()}>
                    {busy ? 'กำลังส่งรหัส…' : 'ส่งรหัสยืนยัน'}
                  </button>
                </form>
              ) : (
                <form onSubmit={(e) => { void verify(e); }} style={{ display: 'grid', gap: 10 }}>
                  <p className="muted" style={{ margin: 0, fontSize: 13 }}>
                    กรอกรหัส 6 หลักที่ส่งไปที่ <strong>{sentTo}</strong>
                  </p>
                  <TextInput
                    inputMode="numeric"
                    pattern="\d{6}"
                    maxLength={6}
                    required
                    value={code}
                    onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
                    placeholder="000000"
                    autoComplete="one-time-code"
                    aria-label="รหัสยืนยัน 6 หลัก"
                  />
                  <button type="submit" className="btn btn-primary btn-block" disabled={busy || code.length !== 6}>
                    {busy ? 'กำลังตรวจสอบ…' : 'ยืนยันอีเมล'}
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-block"
                    disabled={busy}
                    onClick={() => { setSentTo(''); setCode(''); }}
                  >
                    เปลี่ยนอีเมล / ขอรหัสใหม่
                  </button>
                </form>
              )}
            </>
          )}
        </div>

        <div className="sec" style={{ paddingLeft: 0 }}>
          <h2 style={{ fontSize: 15, color: 'var(--text-muted)', fontWeight: 500 }}>การเชื่อมต่อ LINE</h2>
        </div>
        <div className="card" style={{ padding: 16, marginBottom: 16 }}>
          {identity?.linked ? (
            <div style={{ display: 'grid', gap: 12 }}>
              <div className="row-between" style={{ gap: 10, alignItems: 'center' }}>
                <div style={{ display: 'flex', gap: 10, alignItems: 'center', minWidth: 0 }}>
                  <IconLine size={28} />
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontWeight: 600 }}>{identity.display_name || 'บัญชี LINE'}</div>
                    {identity.linked_at && (
                      <div className="muted" style={{ fontSize: 12 }}>เชื่อมต่อเมื่อ {when(identity.linked_at)}</div>
                    )}
                  </div>
                </div>
                <Badge kind="ok">เชื่อมต่อแล้ว</Badge>
              </div>
              <button
                type="button"
                className="btn btn-ghost btn-block"
                disabled={unlinking || !identity.has_real_email}
                onClick={() => setConfirmUnlink(true)}
              >
                {unlinking ? 'กำลังปลด…' : 'ปลดการเชื่อมต่อ LINE'}
              </button>
              {!identity.has_real_email && (
                <p className="muted" style={{ margin: 0, fontSize: 12 }}>
                  ปลดไม่ได้จนกว่าจะผูกอีเมลจริง เพราะ LINE เป็นช่องทางเดียวที่ใช้เข้าบัญชีนี้
                </p>
              )}
            </div>
          ) : cfg?.login_enabled ? (
            <div style={{ display: 'grid', gap: 10 }}>
              <p className="muted" style={{ margin: 0, fontSize: 13, lineHeight: 1.7 }}>
                เชื่อมต่อ LINE แล้วเข้าสู่ระบบด้วย LINE ได้โดยไม่ต้องกรอกรหัสผ่าน
              </p>
              <LineLoginButton mode="link" next="/me/settings/line" />
            </div>
          ) : (
            <p className="muted" style={{ margin: 0, fontSize: 13 }}>ขณะนี้ยังไม่เปิดให้เชื่อมต่อ LINE</p>
          )}
        </div>

        {cfg?.add_friend_url && (
          <a
            href={cfg.add_friend_url}
            target="_blank"
            rel="noopener noreferrer"
            className="btn btn-ghost btn-block"
            style={{ gap: 8 }}
          >
            <IconLine size={20} />
            <span>ติดต่อทีมงานทาง LINE</span>
            <IconExternalLink size={14} />
          </a>
        )}
      </div>
      <ConfirmDialog
        open={confirmUnlink}
        title="ปลดการเชื่อมต่อ LINE?"
        description="หลังปลดแล้วจะเข้าสู่ระบบด้วย LINE ไม่ได้ ใช้อีเมลและรหัสผ่านแทน"
        confirmLabel="ปลดการเชื่อมต่อ"
        danger
        busy={unlinking}
        onConfirm={() => { void unlink(); }}
        onCancel={() => setConfirmUnlink(false)}
      />
    </>
  );
}
