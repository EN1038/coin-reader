import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Topbar } from '../components/Topbar';
import { Badge } from '../components/Badge';
import { MockBanner } from '../components/MockBanner';
import { UserAvatar } from '../components/UserAvatar';
import { IconChevronRight } from '../components/icons';
import { InstallAppButton } from '../components/InstallAppButton';
import { Switch } from '../components/Switch';
import { PalettePicker } from '../components/PalettePicker';
import { toast } from '../components/Toast';
import { useApp } from '../context/AppContext';
import { useTheme } from '../context/ThemeContext';
import { THEME_PALETTES } from '../lib/themePalettes';
import { api } from '../lib/supabase';
import { CONTACT_EMAIL } from '../lib/brand';
import { TWILIGHT_COLLECTION_HIDDEN } from '../lib/hiddenFeatures';
import { profilePathFor } from '../lib/profileSlug';
import { hasRealEmail } from '../lib/realEmail';
import type { AuthorRecord } from '../lib/types';
import { notifyError } from '../lib/errors';
import { notifyCode } from '../lib/errors';
import { compressAvatarFile } from '../lib/avatar';
import { optimizeImageFile } from '../lib/optimizeImage';

export function SettingsPage() {
  const { user, refresh, isMock, logout } = useApp();
  const { theme, setTheme, palette } = useTheme();
  const paletteLabel = THEME_PALETTES.find((p) => p.id === palette)?.label ?? 'น้ำเงิน';
  const nav = useNavigate();
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(user?.display_name ?? '');
  const [bio, setBio] = useState(user?.bio ?? '');
  const [saving, setSaving] = useState(false);
  const [imageBusy, setImageBusy] = useState<'avatar' | 'banner' | null>(null);
  const [myAuthor, setMyAuthor] = useState<AuthorRecord | null>(null);

  useEffect(() => {
    if (!editing && user) {
      setName(user.display_name);
      setBio(user.bio ?? '');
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
    setBio(user.bio ?? '');
  }

  function cancelEdit() {
    if (!user) return;
    setEditing(false);
    setName(user.display_name);
    setBio(user.bio ?? '');
  }

  async function saveProfile(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const next = await api.updateProfile({
        display_name: name,
        bio,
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

  async function changeImage(kind: 'avatar' | 'banner', file: File | null) {
    if (!user || !file) return;
    if (!file.type.startsWith('image/')) { notifyCode('VAL-032'); return; }
    setImageBusy(kind);
    try {
      const blob = kind === 'avatar'
        ? await compressAvatarFile(file)
        : (await optimizeImageFile(file, { maxEdge: 1600, maxBytes: 900_000 })).blob;
      if (blob.size > 2_000_000) { notifyCode('VAL-032'); return; }
      await api.updateProfile({ display_name: user.display_name, ...(kind === 'avatar' ? { avatar_blob: blob } : { banner_blob: blob }) });
      await refresh();
      toast.ok(kind === 'avatar' ? 'เปลี่ยนรูปโปรไฟล์แล้ว' : 'เปลี่ยนภาพพื้นหลังแล้ว');
    } catch (err) { notifyError(err); }
    finally { setImageBusy(null); }
  }

  async function clearImage(kind: 'avatar' | 'banner') {
    if (!user) return;
    setImageBusy(kind);
    try {
      await api.updateProfile({ display_name: user.display_name, ...(kind === 'avatar' ? { clear_avatar: true } : { clear_banner: true }) });
      await refresh();
      toast.ok('ลบรูปแล้ว');
    } catch (err) { notifyError(err); }
    finally { setImageBusy(null); }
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
              <div className="field">
                <label htmlFor="settings-reader-bio">คำแนะนำตัวบนโปรไฟล์สาธารณะ</label>
                <textarea id="settings-reader-bio" value={bio} onChange={(e) => setBio(e.target.value)} maxLength={500} rows={3} placeholder="เล่าเกี่ยวกับตัวคุณสั้น ๆ" />
              </div>
              <div className="sub">เปลี่ยนรูปโปรไฟล์และภาพพื้นหลังได้ด้านล่าง</div>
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
              {user.bio && <div className="sub" style={{ marginTop: 6 }}>{user.bio}</div>}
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

      <div className="sec"><h2 style={{ fontSize: 16 }}>รูปโปรไฟล์และพื้นหลัง</h2></div>
      <div className="settings-group">
        <div className="item" style={{ gap: 16, flexWrap: 'wrap' }}>
          <UserAvatar name={user.display_name} src={user.avatar_url ?? null} className="settings-av" />
          <div style={{ flex: 1, minWidth: 180 }}><strong>รูปโปรไฟล์</strong><div className="sub">แสดงข้างชื่อและบนหน้าโปรไฟล์</div></div>
          <label className="btn btn-ghost" style={{ cursor: imageBusy ? 'wait' : 'pointer' }}>
            {imageBusy === 'avatar' ? 'กำลังอัปโหลด…' : 'เลือกรูป'}
            <input type="file" accept="image/*" hidden disabled={Boolean(imageBusy)} onChange={(e) => { void changeImage('avatar', e.target.files?.[0] ?? null); e.target.value = ''; }} />
          </label>
          {user.avatar_url && <button type="button" className="btn btn-ghost" disabled={Boolean(imageBusy)} onClick={() => { void clearImage('avatar'); }}>ลบรูป</button>}
        </div>
        <div className="item" style={{ display: 'block' }}>
          <strong>ภาพพื้นหลังโปรไฟล์</strong>
          <div className="sub">แสดงบนการ์ดโปรไฟล์ ทั้งมือถือและคอมพิวเตอร์</div>
          <div className={`settings-banner-preview${user.banner_url ? ' has-img' : ''}`} style={user.banner_url ? { backgroundImage: `url(${JSON.stringify(user.banner_url)})` } : undefined} aria-hidden />
          <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
            <label className="btn btn-ghost" style={{ cursor: imageBusy ? 'wait' : 'pointer' }}>
              {imageBusy === 'banner' ? 'กำลังอัปโหลด…' : 'เลือกภาพพื้นหลัง'}
              <input type="file" accept="image/*" hidden disabled={Boolean(imageBusy)} onChange={(e) => { void changeImage('banner', e.target.files?.[0] ?? null); e.target.value = ''; }} />
            </label>
            {user.banner_url && <button type="button" className="btn btn-ghost" disabled={Boolean(imageBusy)} onClick={() => { void clearImage('banner'); }}>ลบพื้นหลัง</button>}
          </div>
        </div>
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
                <div>ภาพพื้นหลังหน้า Creator</div>
                <div className="sub">ภาพนี้กำหนดโดยแอดมิน ส่วนภาพพื้นหลังโปรไฟล์ของคุณเปลี่ยนได้ด้านบน</div>
                <div
                  className={`settings-banner-preview${bannerUrl ? ' has-img' : ''}`}
                  style={bannerUrl ? { backgroundImage: `url(${JSON.stringify(bannerUrl)})` } : undefined}
                  aria-hidden
                />
                <div className="sub" style={{ marginTop: 10 }}>หากต้องการปลดล็อกของตกแต่ง โปรดรับผ่านกิจกรรมหรือให้แอดมินมอบให้</div>
              </div>
            </div>
            <Link to={user ? `${profilePathFor(user)}?view=public` : `/authors/${myAuthor!.id}`} className="item">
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
        <div className="item settings-palette-item">
          <div>
            สีธีม
            <div className="sub">ตอนนี้: {paletteLabel} · ใช้กับโหมดสว่างและมืด</div>
          </div>
        </div>
        <div className="settings-palette-row">
          <PalettePicker />
        </div>
        <InstallAppButton variant="settings" />
        <div className="item">
          <div>
            ธีมหน้าอ่าน
            <div className="sub">ตามธีมแอป · สีตามพาเลตที่เลือก</div>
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
