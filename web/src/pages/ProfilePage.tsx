import { Link, Navigate, useNavigate, useParams } from 'react-router-dom';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { errMessage, useApp } from '../context/AppContext';
import { ThemeToggle } from '../components/ThemeToggle';
import { CoinAmount } from '../components/CoinAmount';
import { useSiteAsset } from '../context/SiteAssetsContext';
import { toast } from '../components/Toast';
import { mockDb } from '../lib/mock/store';
import {
  decodeProfileSlug,
  profilePathFor,
  profileSlugFor,
  slugsMatch,
} from '../lib/profileSlug';
import { api, isMockMode } from '../lib/supabase';
import { compressAvatarFile } from '../lib/avatar';
import { optimizeImageFile } from '../lib/optimizeImage';
import type { AuthorRecord, SessionUser } from '../lib/types';
import {
  IconBook,
  IconChevronRight,
  IconClock,
  IconDevices,
  IconExternalLink,
  IconEye,
  IconImage,
  IconLogout,
  IconSearch,
  IconShelf,
  IconUser,
  IconX,
} from '../components/icons';
import { UserAvatar } from '../components/UserAvatar';
import { PageLoading } from '../components/PageLoading';

function pageUrlLabel(raw: string): string {
  try {
    const u = new URL(raw);
    const host = u.hostname.replace(/^www\./, '');
    const path = u.pathname.replace(/\/$/, '');
    const short = path && path !== '/' ? `${host}${path}` : host;
    return short.length > 36 ? `${short.slice(0, 34)}…` : short;
  } catch {
    return raw.length > 36 ? `${raw.slice(0, 34)}…` : raw;
  }
}

function findAccountUserBySlug(slug: string): SessionUser | null {
  const accounts = mockDb.getState().accounts;
  for (const row of Object.values(accounts)) {
    if (row.deleted) continue;
    if (slugsMatch(profileSlugFor(row.user), slug)) return row.user;
  }
  return null;
}

function ProfileLink({
  to,
  icon,
  label,
  hint,
  variant = 'default',
}: {
  to?: string;
  icon: ReactNode;
  label: string;
  hint?: string;
  variant?: 'default' | 'pending' | 'rejected';
}) {
  const className = [
    'profile-link',
    variant === 'pending' ? 'is-pending' : '',
    variant === 'rejected' ? 'is-rejected' : '',
  ].filter(Boolean).join(' ');

  const body = (
    <>
      <span className="profile-link-ic" aria-hidden>{icon}</span>
      <span className="profile-link-copy">
        <strong>{label}</strong>
        {hint && <small>{hint}</small>}
      </span>
      {variant !== 'pending' && to ? (
        <IconChevronRight size={18} className="profile-link-chev" />
      ) : null}
    </>
  );

  if (variant === 'pending' || !to) {
    return (
      <div className={className} role="status" aria-live="polite">
        {body}
      </div>
    );
  }

  return (
    <Link to={to} className={className}>
      {body}
    </Link>
  );
}

export function ProfilePage() {
  const { slug: rawSlug } = useParams();
  const slug = decodeProfileSlug(rawSlug ?? '');
  const { user, gold, diamond, logout, loading, isMock, refresh } = useApp();
  const nav = useNavigate();
  const goldIcon = useSiteAsset('currency_gold');
  const avatarRef = useRef<HTMLInputElement>(null);
  const bannerRef = useRef<HTMLInputElement>(null);
  const [showAdmin, setShowAdmin] = useState(false);
  const [myAuthor, setMyAuthor] = useState<AuthorRecord | null | undefined>(undefined);
  const [name, setName] = useState('');
  const [nameBusy, setNameBusy] = useState(false);
  const [avatarBusy, setAvatarBusy] = useState(false);
  const [bannerBusy, setBannerBusy] = useState(false);
  const [bio, setBio] = useState('');
  const [bioBusy, setBioBusy] = useState(false);

  const viewed = useMemo(() => {
    if (user && slugsMatch(profileSlugFor(user), slug)) return user;
    return findAccountUserBySlug(slug);
  }, [user, slug]);

  const isOwn = !!(user && viewed && user.id === viewed.id);
  const mockAuthor = viewed ? mockDb.authorForUser(viewed.id) : undefined;
  const author = isOwn
    ? (myAuthor === undefined ? mockAuthor : myAuthor)
    : mockAuthor;

  useEffect(() => {
    if (!isOwn || !user) {
      setShowAdmin(false);
      setMyAuthor(undefined);
      return;
    }
    setName(user.display_name);
    let cancelled = false;
    api.getMyAuthor()
      .then((a) => { if (!cancelled) setMyAuthor(a); })
      .catch(() => { if (!cancelled) setMyAuthor(null); });

    // Soft-launch: mock เปิด admin ได้ทุกคน · real ต้องผ่าน isAdmin()
    if (isMock || isMockMode) {
      setShowAdmin(true);
      return () => { cancelled = true; };
    }
    api.isAdmin()
      .then((ok) => { if (!cancelled) setShowAdmin(ok); })
      .catch(() => { if (!cancelled) setShowAdmin(false); });
    return () => { cancelled = true; };
  }, [isOwn, user, isMock]);

  useEffect(() => {
    if (user && isOwn) setName(user.display_name);
  }, [user?.display_name, isOwn, user]);

  useEffect(() => {
    if (author?.status === 'approved') setBio(author.bio ?? '');
    else setBio('');
  }, [author?.id, author?.status, author?.bio]);

  const writerLink = (() => {
    if (!author) {
      return {
        to: '/writer/register',
        label: 'สมัครเป็น Creator',
        hint: 'ส่งใบสมัครเพื่อเริ่มลงผลงาน',
        variant: 'default' as const,
      };
    }
    if (author.status === 'pending') {
      return {
        to: undefined,
        label: 'รอการอนุมัติ',
        hint: 'ใบสมัคร Creator อยู่ระหว่างตรวจ',
        variant: 'pending' as const,
      };
    }
    if (author.status === 'rejected') {
      return {
        to: '/writer/register',
        label: 'สมัครไม่ผ่าน · สมัครใหม่',
        hint: 'กดเพื่อดูเหตุผลและส่งใบสมัครใหม่',
        variant: 'rejected' as const,
      };
    }
    if (author.status === 'suspended') {
      return {
        to: undefined,
        label: 'บัญชี Creator ถูกระงับ',
        hint: 'ติดต่อแอดมินหากต้องการสอบถาม',
        variant: 'rejected' as const,
      };
    }
    return {
      to: '/writer',
      label: 'Creator',
      hint: 'ผลงาน · ตอน · ถอน Diamond',
      variant: 'default' as const,
    };
  })();

  async function onLogout() {
    await logout();
    nav('/');
  }

  async function saveName() {
    if (!user) return;
    const nextName = name.trim();
    if (!nextName) {
      setName(user.display_name);
      toast.error('กรุณาระบุชื่อที่แสดง');
      return;
    }
    if (nextName === user.display_name) return;
    setNameBusy(true);
    try {
      const next = await api.updateProfile({ display_name: nextName });
      await refresh();
      toast.ok('อัปเดตชื่อแล้ว');
      if (!slugsMatch(profileSlugFor(next), slug)) {
        nav(profilePathFor(next), { replace: true });
      }
    } catch (err) {
      setName(user.display_name);
      toast.error(errMessage(err));
    } finally {
      setNameBusy(false);
    }
  }

  async function onPickAvatar(file: File | undefined) {
    if (!file || !user) return;
    setAvatarBusy(true);
    try {
      const blob = await compressAvatarFile(file);
      const next = await api.updateProfile({
        display_name: user.display_name,
        avatar_blob: blob,
      });
      await refresh();
      toast.ok('อัปเดตรูปโปรไฟล์แล้ว');
      if (!slugsMatch(profileSlugFor(next), slug)) {
        nav(profilePathFor(next), { replace: true });
      }
    } catch (e) {
      toast.error(errMessage(e));
    } finally {
      setAvatarBusy(false);
      if (avatarRef.current) avatarRef.current.value = '';
    }
  }

  async function onPickBanner(file: File | undefined) {
    if (!file || !api.updateAuthorBanner) return;
    setBannerBusy(true);
    try {
      const out = await optimizeImageFile(file, { maxEdge: 1920, quality: 0.82, maxBytes: 900_000 });
      const next = await api.updateAuthorBanner({ banner_blob: out.blob });
      setMyAuthor((prev) => (prev ? {
        ...prev,
        banner_url: next.banner_url ?? null,
        banner_path: null,
      } : prev));
      toast.ok('อัปเดตพื้นหลังการ์ดแล้ว');
    } catch (e) {
      toast.error(errMessage(e));
    } finally {
      setBannerBusy(false);
      if (bannerRef.current) bannerRef.current.value = '';
    }
  }

  async function clearBanner() {
    if (!api.updateAuthorBanner) return;
    setBannerBusy(true);
    try {
      const next = await api.updateAuthorBanner({ clear_banner: true });
      setMyAuthor((prev) => (prev ? {
        ...prev,
        banner_url: next.banner_url ?? null,
        banner_path: null,
      } : prev));
      toast.ok('ล้างพื้นหลังแล้ว');
    } catch (e) {
      toast.error(errMessage(e));
    } finally {
      setBannerBusy(false);
    }
  }

  async function saveBio() {
    if (!api.updateAuthorProfile || author?.status !== 'approved') return;
    const nextBio = bio.trim();
    const prevBio = (author.bio ?? '').trim();
    if (nextBio === prevBio) return;
    if (nextBio.length > 2000) {
      toast.error('คำแนะนำตัวยาวเกินไป');
      setBio(author.bio ?? '');
      return;
    }
    setBioBusy(true);
    try {
      const next = await api.updateAuthorProfile({ bio: nextBio });
      setMyAuthor((prev) => (prev ? { ...prev, bio: next.bio } : prev));
      setBio(next.bio ?? '');
      toast.ok('อัปเดตคำแนะนำตัวแล้ว');
    } catch (e) {
      setBio(author.bio ?? '');
      toast.error(errMessage(e));
    } finally {
      setBioBusy(false);
    }
  }

  if (loading) {
    return <PageLoading variant="full" label="กำลังโหลดโปรไฟล์…" />;
  }

  // ชื่อไทยเก่าใน URL → พาไป slug ใหม่สั้น ๆ
  if (user && !slugsMatch(profileSlugFor(user), slug)) {
    const thaiish = /[\u0e00-\u0e7f]/.test(slug);
    if (thaiish && slug.replace(/-/g, '') === user.display_name.replace(/\s+/g, '')) {
      return <Navigate to={profilePathFor(user)} replace />;
    }
  }

  if (!viewed) {
    return (
      <div className="pad center" style={{ paddingTop: 48 }}>
        <p className="mb-3">ไม่พบโปรไฟล์ «{slug}»</p>
        <Link className="btn btn-primary" to={user ? profilePathFor(user) : '/me'}>
          กลับโปรไฟล์ของฉัน
        </Link>
      </div>
    );
  }

  const profile = viewed;
  const handle = profileSlugFor(profile);
  const canEditBanner = Boolean(
    isOwn && author?.status === 'approved' && api.updateAuthorBanner,
  );
  const cardBannerUrl =
    author?.status === 'approved' ? (author.banner_url?.trim() || '') : '';
  const cardBannerStyle = cardBannerUrl
    ? { ['--profile-card-banner' as string]: `url(${JSON.stringify(cardBannerUrl)})` }
    : undefined;

  function renderIdentity(opts?: { editable?: boolean }) {
    const editable = Boolean(opts?.editable && isOwn);
    return (
      <>
        <div className="profile-id">
          <div className={`profile-av-wrap${editable ? ' is-editing' : ''}`}>
            <UserAvatar
              name={editable ? (name || profile.display_name) : profile.display_name}
              src={profile.avatar_url ?? null}
              className="profile-av"
            />
            {editable ? (
              <>
                <button
                  type="button"
                  className="profile-av-edit"
                  disabled={avatarBusy}
                  onClick={() => avatarRef.current?.click()}
                >
                  {avatarBusy ? 'กำลังอัปโหลด…' : 'เปลี่ยนรูป'}
                </button>
                <input
                  ref={avatarRef}
                  type="file"
                  accept="image/*"
                  hidden
                  onChange={(e) => {
                    void onPickAvatar(e.target.files?.[0]);
                  }}
                />
              </>
            ) : null}
          </div>
          <div className="profile-id-copy">
            {editable ? (
              <input
                id="profile-card-name"
                className="profile-name-input"
                value={name}
                onChange={(e) => setName(e.target.value)}
                onBlur={() => { void saveName(); }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    (e.target as HTMLInputElement).blur();
                  }
                }}
                maxLength={40}
                disabled={nameBusy}
                autoComplete="nickname"
                aria-label="ชื่อที่แสดง"
              />
            ) : (
              <h1 className="profile-name">{profile.display_name}</h1>
            )}
            <p className="profile-handle">/{handle}</p>
            {author?.status === 'approved' && (
              <div className="profile-role-row">
                <Link to={`/authors/${author.id}`} className="profile-role-chip">
                  Creator
                </Link>
                {author.portfolio_url ? (
                  <a
                    href={author.portfolio_url}
                    target="_blank"
                    rel="noreferrer"
                    className="profile-page-link"
                    title={author.portfolio_url}
                  >
                    <IconExternalLink size={13} />
                    <span>{pageUrlLabel(author.portfolio_url)}</span>
                  </a>
                ) : null}
              </div>
            )}
            {isOwn && author?.status === 'pending' && (
              <span className="profile-role-chip profile-role-chip-pending">
                รอการอนุมัติ
              </span>
            )}
            {isOwn && author?.status === 'rejected' && (
              <Link to="/writer/register" className="profile-role-chip profile-role-chip-danger">
                สมัครไม่ผ่าน · สมัครใหม่
              </Link>
            )}
          </div>
        </div>

        {isOwn && (
          <div
            className={`profile-stats profile-stats-${author?.status === 'approved' ? 2 : 1}`}
            aria-label="ยอดคงเหลือ"
          >
            <div className="profile-stat">
              <CoinAmount value={gold} currency="gold" size={22} />
            </div>
            {author?.status === 'approved' && (
              <div className="profile-stat">
                <CoinAmount value={diamond} currency="diamond" size={22} />
              </div>
            )}
          </div>
        )}
      </>
    );
  }

  const quickNav = isOwn && (
    <nav className="profile-quick" aria-label="ทางลัด">
      <Link to="/library" className="profile-quick-item">
        <IconShelf size={20} />
        <span>ชั้นหนังสือ</span>
      </Link>
      <Link to="/library?tab=history" className="profile-quick-item">
        <IconClock size={20} />
        <span>ประวัติอ่าน</span>
      </Link>
      <Link to="/wallet/topup" className="profile-quick-item">
        <img src={goldIcon} alt="" width={20} height={20} decoding="async" />
        <span>เติมเหรียญ</span>
      </Link>
    </nav>
  );

  const publicProfileTo =
    author?.status === 'approved' ? `/authors/${author.id}` : null;

  const cardToolbar = isOwn && publicProfileTo ? (
    <div className="profile-card-toolbar">
      <Link
        to={publicProfileTo}
        className="profile-card-icon-btn"
        aria-label="ดูหน้าโปรไฟล์สาธารณะ"
        title="ดูหน้าโปรไฟล์"
      >
        <IconEye size={18} />
      </Link>
    </div>
  ) : null;

  const canEditCreatorProfile = Boolean(
    isOwn && author?.status === 'approved' && api.updateAuthorProfile,
  );

  const cardCreatorFields = canEditCreatorProfile ? (
    <div className="profile-card-creator-fields">
      <label className="profile-card-bio-label" htmlFor="profile-card-bio">คำแนะนำตัว Creator</label>
      <textarea
        id="profile-card-bio"
        className="profile-card-bio"
        value={bio}
        onChange={(e) => setBio(e.target.value)}
        onBlur={() => { void saveBio(); }}
        maxLength={2000}
        rows={3}
        disabled={bioBusy}
        placeholder="แนะนำตัวสั้น ๆ บนหน้า Creator"
      />
      {canEditBanner ? (
        <div className="profile-card-banner-actions">
          <input
            ref={bannerRef}
            type="file"
            accept="image/*"
            hidden
            onChange={(e) => {
              void onPickBanner(e.target.files?.[0]);
            }}
          />
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            disabled={bannerBusy}
            onClick={() => bannerRef.current?.click()}
          >
            <IconImage size={16} />
            <span>{bannerBusy ? 'กำลังอัปโหลด…' : cardBannerUrl ? 'เปลี่ยนพื้นหลังการ์ด' : 'ตั้งพื้นหลังการ์ด'}</span>
          </button>
          {cardBannerUrl ? (
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              disabled={bannerBusy}
              onClick={() => { void clearBanner(); }}
            >
              <IconX size={16} />
              <span>ล้างพื้นหลัง</span>
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  ) : canEditBanner ? (
    <div className="profile-card-banner-actions">
      <input
        ref={bannerRef}
        type="file"
        accept="image/*"
        hidden
        onChange={(e) => {
          void onPickBanner(e.target.files?.[0]);
        }}
      />
      <button
        type="button"
        className="btn btn-ghost btn-sm"
        disabled={bannerBusy}
        onClick={() => bannerRef.current?.click()}
      >
        <IconImage size={16} />
        <span>{bannerBusy ? 'กำลังอัปโหลด…' : cardBannerUrl ? 'เปลี่ยนพื้นหลังการ์ด' : 'ตั้งพื้นหลังการ์ด'}</span>
      </button>
      {cardBannerUrl ? (
        <button
          type="button"
          className="btn btn-ghost btn-sm"
          disabled={bannerBusy}
          onClick={() => { void clearBanner(); }}
        >
          <IconX size={16} />
          <span>ล้างพื้นหลัง</span>
        </button>
      ) : null}
    </div>
  ) : null;

  return (
    <div className="profile-page">
      <div className="profile-frame">
        <aside className="profile-rail">
          <div
            className={`profile-rail-card${cardBannerUrl ? ' has-banner' : ''}${publicProfileTo && isOwn ? ' has-toolbar' : ''}`}
            style={cardBannerStyle}
          >
            {cardToolbar}
            {renderIdentity({ editable: true })}
            {cardCreatorFields}
            {isOwn && (
              <>
                <div className="profile-rail-theme">
                  <ThemeToggle />
                </div>
                <button type="button" className="profile-logout" onClick={onLogout}>
                  <IconLogout size={18} />
                  <span>ออกจากระบบ</span>
                </button>
              </>
            )}
          </div>
        </aside>

        <div className="profile-main">
          {/* Mobile-only hero strip (rail card hidden on small via CSS swap) */}
          <header
            className={`profile-hero profile-hero-mobile${cardBannerUrl ? ' has-banner' : ''}`}
            style={cardBannerStyle}
          >
            <div className="profile-hero-inner">{renderIdentity()}</div>
          </header>

          <div className="profile-sheet">
            {isOwn ? (
              <>
                <div className="profile-sheet-top profile-sheet-top-mobile">
                  <div className="profile-sheet-top-row">
                    <ThemeToggle />
                    {publicProfileTo ? (
                      <div className="profile-card-toolbar profile-card-toolbar-inline">
                        <Link
                          to={publicProfileTo}
                          className="profile-card-icon-btn"
                          aria-label="ดูหน้าโปรไฟล์สาธารณะ"
                          title="ดูหน้าโปรไฟล์"
                        >
                          <IconEye size={18} />
                        </Link>
                      </div>
                    ) : null}
                  </div>
                  <div className="profile-card-edit-form profile-card-edit-form-mobile">
                    <div className="field">
                      <label htmlFor="profile-card-name-mobile">ชื่อที่แสดง</label>
                      <input
                        id="profile-card-name-mobile"
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        onBlur={() => { void saveName(); }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            (e.target as HTMLInputElement).blur();
                          }
                        }}
                        maxLength={40}
                        disabled={nameBusy}
                        autoComplete="nickname"
                      />
                    </div>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      disabled={avatarBusy}
                      onClick={() => avatarRef.current?.click()}
                    >
                      {avatarBusy ? 'กำลังอัปโหลดรูป…' : 'เปลี่ยนรูปโปรไฟล์'}
                    </button>
                    {cardCreatorFields}
                  </div>
                </div>

                {quickNav}

                <div className="profile-panels">
                  <section className="profile-section">
                    <h2 className="profile-section-title">บัญชี</h2>
                    <nav className="profile-links">
                      <ProfileLink
                        to="/me/settings/devices"
                        icon={<IconDevices size={18} />}
                        label="ความปลอดภัย"
                        hint="อุปกรณ์ที่เข้าสู่ระบบ"
                      />
                      <ProfileLink
                        to="/wallet"
                        icon={<img src={goldIcon} alt="" width={18} height={18} decoding="async" />}
                        label="กระเป๋าตัง"
                        hint="ยอดคงเหลือและประวัติ"
                      />
                      <ProfileLink to="/library" icon={<IconShelf size={18} />} label="ชั้นหนังสือ" hint="เรื่องที่ติดตาม" />
                      <ProfileLink to="/library?tab=history" icon={<IconClock size={18} />} label="ประวัติการอ่าน" hint="ตอนที่ค้างไว้ · อ่านต่อ" />
                    </nav>
                  </section>

                  <section className="profile-section">
                    <h2 className="profile-section-title">กิจกรรม</h2>
                    <nav className="profile-links">
                      <ProfileLink to="/help" icon={<IconSearch size={18} />} label="ศูนย์ช่วยเหลือ" />
                      <ProfileLink
                        to={writerLink.to}
                        icon={<IconBook size={18} />}
                        label={writerLink.label}
                        hint={writerLink.hint}
                        variant={writerLink.variant}
                      />
                      {showAdmin && (
                        <ProfileLink to="/admin" icon={<IconUser size={18} />} label="แอดมิน" hint="CMS · คิวอนุมัติ" />
                      )}
                    </nav>
                  </section>

                  <section className="profile-section profile-legal">
                    <h2 className="profile-section-title">กฎหมาย</h2>
                    <div className="profile-legal-card">
                      <div className="profile-legal-links">
                        <Link to="/legal/tos">ข้อกำหนด</Link>
                        <Link to="/legal/privacy">ความเป็นส่วนตัว</Link>
                        <Link to="/legal/coins">นโยบายเหรียญ</Link>
                        <Link to="/legal/takedown">แจ้งละเมิด</Link>
                      </div>
                    </div>
                  </section>
                </div>

                <button type="button" className="profile-logout profile-logout-mobile" onClick={onLogout}>
                  <IconLogout size={18} />
                  <span>ออกจากระบบ</span>
                </button>
              </>
            ) : (
              <section className="profile-section" style={{ marginTop: 0 }}>
                <h2 className="profile-section-title">โปรไฟล์สาธารณะ</h2>
                {author?.status === 'approved' ? (
                  <Link className="btn btn-primary btn-block" to={`/authors/${author.id}`}>
                    ดูผลงาน Creator
                  </Link>
                ) : (
                  <p className="muted" style={{ fontSize: 14 }}>ยังไม่มีผลงานสาธารณะ</p>
                )}
                {user && (
                  <Link className="btn btn-ghost btn-block mt-2" to={profilePathFor(user)}>
                    กลับโปรไฟล์ของฉัน
                  </Link>
                )}
              </section>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
