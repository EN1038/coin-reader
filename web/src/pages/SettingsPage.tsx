import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Topbar } from '../components/Topbar';
import { Badge } from '../components/Badge';
import { MockBanner } from '../components/MockBanner';
import { UserAvatar } from '../components/UserAvatar';
import { IconChevronRight } from '../components/icons';
import { Switch } from '../components/Switch';
import { toast } from '../components/Toast';
import { useApp } from '../context/AppContext';
import { useTheme } from '../context/ThemeContext';
import { api } from '../lib/supabase';
import { CONTACT_EMAIL } from '../lib/brand';
import { TWILIGHT_COLLECTION_HIDDEN } from '../lib/hiddenFeatures';
import { profilePathFor } from '../lib/profileSlug';
import { hasRealEmail } from '../lib/realEmail';
import type { AuthorRecord } from '../lib/types';
import { notifyError } from '../lib/errors';

export function SettingsPage() {
  const { user, refresh, isMock, logout } = useApp();
  const { theme, setTheme } = useTheme();
  const nav = useNavigate();
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(user?.display_name ?? '');
  const [saving, setSaving] = useState(false);
  const [myAuthor, setMyAuthor] = useState<AuthorRecord | null>(null);

  useEffect(() => {
    if (!editing && user) {
      setName(user.display_name);
    }
  }, [user, editing]);

  useEffect(() => {
    if (!user) {
      setMyAuthor(null);
      return;
    }
    let cancelled = false;
    void api.getMyAuthor()
      .then((a) => {
        if (!cancelled) setMyAuthor(a?.status === 'approved' ? a : null);
      })
      .catch(() => {
        if (!cancelled) setMyAuthor(null);
      });
    return () => { cancelled = true; };
  }, [user?.id]);

  if (!user) {
    return (
      <>
        <Topbar title="ตั้งค่าบัญชี" back="/me" showCoin={false} />
        <div className="pad form-narrow">
          <div className="card center">
            <p className="mb-3">กรุณาเข้าสู่ระบบก่อนตั้งค่าบัญชี</p>
            <Link to="/auth/login?next=/me/settings" className="btn btn-primary btn-block">เข้าสู่ระบบ</Link>
          </div>
        </div>
      </>
    );
  }

  const backTo = profilePathFor(user);

  function startEdit() {
    if (!user) return;
    setEditing(true);
    setName(user.display_name);
  }

  function cancelEdit() {
    if (!user) return;
    setEditing(false);
    setName(user.display_name);
  }

  async function saveProfile(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const next = await api.updateProfile({
        display_name: name,
      });
      await refresh();
      toast.ok('บันทึกแล้ว');
      setEditing(false);
      nav(profilePathFor(next), { replace: true });
    } catch (err) {
      notifyError(err);
    } finally {
      setSaving(false);
    }
  }

  async function onLogout() {
    await logout();
    nav('/');
  }

  const bannerUrl = myAuthor?.banner_url?.trim() || '';

  return (
    <>
      <Topbar title="ตั้งค่าบัญชี" back={backTo} showCoin={false} />
      {isMock && (
        <div className="pad" style={{ paddingBottom: 0 }}>
          <MockBanner>ตั้งค่าบน mock / localStorage</MockBanner>
        </div>
      )}

      <div className="settings-profile">
        <div className="settings-av-wrap">
          <UserAvatar
            name={name || user.display_name}
            src={user.avatar_url ?? null}
            className="settings-av"
          />
        </div>

        <div style={{ flex: 1, minWidth: 0 }}>
          {editing ? (
            <form className="settings-edit-form" onSubmit={saveProfile}>
              <div className="field">
                <label htmlFor="settings-display-name">ชื่อที่แสดง</label>
                <input
                  id="settings-display-name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  required
                  maxLength={80}
                  autoComplete="nickname"
                />
              </div>
              <div className="sub">รูปโปรไฟล์ กรอบ และพื้นหลังพิเศษกำหนดโดยแอดมินหรือรางวัลกิจกรรม</div>
              <div className="settings-edit-actions">
                <button type="submit" className="btn btn-primary" disabled={saving}>
                  {saving ? 'กำลังบันทึก…' : 'บันทึก'}
                </button>
                <button type="button" className="btn btn-ghost" onClick={cancelEdit} disabled={saving}>
                  ยกเลิก
                </button>
              </div>
            </form>
          ) : (
            <>
              <div style={{ fontFamily: 'var(--font-head)', fontWeight: 600 }}>{user.display_name}</div>
              <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 2 }}>
                {hasRealEmail(user.email) ? user.email : 'บัญชี LINE · ยังไม่ได้ผูกอีเมล'}
              </div>
              {isMock && <Badge kind="ex">บัญชีตัวอย่าง</Badge>}
            </>
          )}
        </div>
        {!editing && (
          <button type="button" className="btn btn-ghost" style={{ minHeight: 36, padding: '0 10px', color: 'var(--text-muted)' }} onClick={startEdit}>
            แก้ไข
          </button>
        )}
      </div>

      {/* TWILIGHT_COLLECTION_HIDDEN */}
      {!TWILIGHT_COLLECTION_HIDDEN && (
        <>
          <div className="sec" style={{ paddingTop: 0 }}>
            <h2 style={{ fontSize: 15, color: 'var(--text-muted)', fontWeight: 500 }}>Twilight Collection</h2>
          </div>
          <div className="settings-group">
            <Link to="/me/collection" className="item">
              <div>
                My Collection
                <div className="sub">ดูของสะสมที่คุณครอบครองแล้ว</div>
              </div>
              <span className="r">
                <IconChevronRight size={18} className="settings-row-ic" />
              </span>
            </Link>
            <Link to="/me/settings/collection" className="item">
              <div>
                Collection Picker
                <div className="sub">เลือกกรอบและพื้นหลังจากของสะสมที่ใช้งานได้</div>
              </div>
              <span className="r">
                <IconChevronRight size={18} className="settings-row-ic" />
              </span>
            </Link>
          </div>
        </>
      )}

      {myAuthor ? (
        <>
          <div className="sec" style={{ paddingTop: 0 }}>
            <h2 style={{ fontSize: 15, color: 'var(--text-muted)', fontWeight: 500 }}>โปรไฟล์ Creator</h2>
          </div>
          <div className="settings-group">
            <div className="item settings-banner-item">
              <div style={{ flex: 1, minWidth: 0 }}>
                <div>ภาพพื้นหลังการ์ดโปรไฟล์</div>
                <div className="sub">แสดงบนการ์ดโปรไฟล์ /u และหน้า Creator โดยแอดมินเป็นผู้กำหนด</div>
                <div
                  className={`settings-banner-preview${bannerUrl ? ' has-img' : ''}`}
                  style={bannerUrl ? { backgroundImage: `url(${JSON.stringify(bannerUrl)})` } : undefined}
                  aria-hidden
                />
                <div className="sub" style={{ marginTop: 10 }}>หากต้องการปลดล็อกของตกแต่ง โปรดรับผ่านกิจกรรมหรือให้แอดมินมอบให้</div>
              </div>
            </div>
            <Link to={`/authors/${myAuthor!.id}`} className="item">
              ดูหน้า Creator
              <span className="r"><IconChevronRight size={18} className="settings-row-ic" /></span>
            </Link>
          </div>
        </>
      ) : null}

      <div className="sec" style={{ paddingTop: myAuthor ? undefined : 0 }}>
        <h2 style={{ fontSize: 15, color: 'var(--text-muted)', fontWeight: 500 }}>ความปลอดภัย</h2>
      </div>
      <div className="settings-group">
        <Link to="/me/settings/devices" className="item">
          <div>
            ความปลอดภัย
            <div className="sub">รหัสผ่าน · อุปกรณ์ที่เข้าสู่ระบบ</div>
          </div>
          <span className="r">
            <IconChevronRight size={18} className="settings-row-ic" />
          </span>
        </Link>
        {api.myLineIdentity && (
          <Link to="/me/settings/line" className="item">
            <div>
              LINE และอีเมล
              <div className="sub">
                {hasRealEmail(user.email)
                  ? 'เชื่อมต่อ LINE เพื่อเข้าสู่ระบบ'
                  : 'ผูกอีเมลจริงก่อนถอนเงินหรือสมัคร Creator'}
              </div>
            </div>
            <span className="r">
              <IconChevronRight size={18} className="settings-row-ic" />
            </span>
          </Link>
        )}
      </div>

      <div className="sec">
        <h2 style={{ fontSize: 15, color: 'var(--text-muted)', fontWeight: 500 }}>การแสดงผล</h2>
      </div>
      <div className="settings-group">
        <div className="item">
          <div>
            ธีมสว่าง / มืด
            <div className="sub">ตอนนี้: {theme === 'dark' ? 'มืด' : 'สว่าง'} (UI)</div>
          </div>
          <Switch
            checked={theme === 'light'}
            onChange={(on) => setTheme(on ? 'light' : 'dark')}
            aria-label="สลับธีมสว่าง"
          />
        </div>
        <div className="item">
          <div>
            ธีมหน้าอ่าน
            <div className="sub">MVP: ตามธีมแอป</div>
          </div>
          <span className="r settings-row-meta">
            {theme === 'dark' ? 'มืด' : 'สว่าง'}
            <IconChevronRight size={18} className="settings-row-ic" />
          </span>
        </div>
      </div>

      <div className="sec">
        <h2 style={{ fontSize: 15, color: 'var(--text-muted)', fontWeight: 500 }}>กฎหมายและสิทธิ</h2>
      </div>
      <div className="settings-group">
        <Link to="/legal/tos" className="item">ข้อกำหนดการใช้ <span className="r"><IconChevronRight size={18} className="settings-row-ic" /></span></Link>
        <Link to="/legal/privacy" className="item">นโยบายความเป็นส่วนตัว <span className="r"><IconChevronRight size={18} className="settings-row-ic" /></span></Link>
        <Link to="/legal/coins" className="item">นโยบายเหรียญ (คืนไม่ได้) <span className="r"><IconChevronRight size={18} className="settings-row-ic" /></span></Link>
        <Link to="/help" className="item">ศูนย์ช่วยเหลือ / รายงานปัญหา <span className="r"><IconChevronRight size={18} className="settings-row-ic" /></span></Link>
      </div>

      <div className="sec">
        <h2 style={{ fontSize: 15, color: 'var(--text-muted)', fontWeight: 500 }}>PDPA สั้น ๆ</h2>
      </div>
      <div className="settings-pdpa">
        <strong>สิทธิของเจ้าของข้อมูล (สรุป)</strong>
        <ul>
          <li>เข้าถึง / ขอสำเนาข้อมูลบัญชีที่เก็บ</li>
          <li>แก้ไขข้อมูลไม่ถูกต้อง</li>
          <li>ขอให้ลบหรือระงับเมื่อเข้าเงื่อนไข</li>
          <li>ถอนความยินยอมบางประเภท (ถ้ามีการขอ)</li>
        </ul>
        <div style={{ marginTop: 10 }}>
          ติดต่อ:{' '}
          <a href={`mailto:${CONTACT_EMAIL}`} style={{ textDecoration: 'underline' }}>{CONTACT_EMAIL}</a>
          {' '}· รายละเอียดเต็มใน{' '}
          <Link to="/legal/privacy" style={{ color: 'var(--primary)' }}>นโยบายความเป็นส่วนตัว</Link>
        </div>
      </div>

      <div className="sec">
        <h2 style={{ fontSize: 15, color: 'var(--text-muted)', fontWeight: 500 }}>โซนอันตราย</h2>
      </div>
      <div className="settings-group">
        <Link to="/me/settings/delete" className="item" style={{ color: 'var(--danger)' }}>
          ลบบัญชี / ปิดการใช้งาน
          <span className="r" style={{ color: 'var(--danger)' }}><IconChevronRight size={18} className="settings-row-ic" /></span>
        </Link>
      </div>

      <div style={{ padding: '4px 16px 8px', fontSize: 12, color: 'var(--text-muted)', lineHeight: 1.55 }}>
        การลบจะปิดการเข้าถึงชั้นหนังสือและประวัติ ·{' '}
        <strong style={{ color: 'var(--text)' }}>เหรียญคงเหลือคืนเป็นเงินสดไม่ได้</strong> ตามนโยบาย
      </div>
      <div style={{ padding: '0 16px 28px' }}>
        <button type="button" className="btn btn-ghost btn-block" onClick={onLogout}>ออกจากระบบ</button>
      </div>
    </>
  );
}
