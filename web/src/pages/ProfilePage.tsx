import { Link, Navigate, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useEffect, useMemo, useState, type CSSProperties, type ReactNode } from 'react';
import { useApp } from '../context/AppContext';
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
import type { PublicReaderProfile } from '../lib/api';
import type { AuthorRecord, CollectionPublicEquipment, SessionUser } from '../lib/types';
import {
  IconBook,
  IconBack,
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
} from '../components/icons';
import { ProfileLookPickerModal } from '../components/ProfileLookPickerModal';
import { UserAvatar } from '../components/UserAvatar';
import { PageLoading } from '../components/PageLoading';
import { TWILIGHT_COLLECTION_HIDDEN } from '../lib/hiddenFeatures';
import { notifyError, notifyCode } from '../lib/errors';
import { isValidPenName, normalizePenName, PEN_NAME_MAX } from '../lib/penName';
import { compressAvatarFile } from '../lib/avatar';
import { optimizeImageFile } from '../lib/optimizeImage';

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
  const [searchParams] = useSearchParams();
  const slug = decodeProfileSlug(rawSlug ?? '');
  const { user, gold, diamond, logout, loading, isMock, refresh } = useApp();
  const nav = useNavigate();
  const goldIcon = useSiteAsset('currency_gold');
  const [showAdmin, setShowAdmin] = useState(false);
  const [myAuthor, setMyAuthor] = useState<AuthorRecord | null | undefined>(undefined);
  const [name, setName] = useState('');
  const [nameBusy, setNameBusy] = useState(false);
  const [bio, setBio] = useState('');
  const [bioBusy, setBioBusy] = useState(false);
  const [penName, setPenName] = useState('');
  const [penNameBusy, setPenNameBusy] = useState(false);
  const [collectionLook, setCollectionLook] = useState<CollectionPublicEquipment | null>(null);
  const [lookPickerOpen, setLookPickerOpen] = useState(false);
  const [imageBusy, setImageBusy] = useState<'avatar' | 'banner' | null>(null);
  const [publicLookup, setPublicLookup] = useState<{ slug: string; profile: PublicReaderProfile | null } | null>(null);

  useEffect(() => {
    let cancelled = false;
    void api.getPublicReaderProfile(slug)
      .then((profile) => { if (!cancelled) setPublicLookup({ slug, profile }); })
      .catch(() => { if (!cancelled) setPublicLookup({ slug, profile: null }); });
    return () => { cancelled = true; };
  }, [slug]);

  const viewed = useMemo(() => {
    if (user && (slugsMatch(profileSlugFor(user), slug) || user.id === slug)) return user;
    if (publicLookup?.slug === slug && publicLookup.profile) {
      const p = publicLookup.profile;
      return {
        id: p.id, email: '', display_name: p.display_name, watermark_id: '',
        avatar_url: p.avatar_url, banner_url: p.banner_url, bio: p.bio,
      } satisfies SessionUser;
    }
    return (isMock || isMockMode) ? findAccountUserBySlug(slug) : null;
  }, [user, slug, publicLookup, isMock]);

  const isOwner = !!(user && viewed && user.id === viewed.id);
  const isOwn = isOwner && searchParams.get('view') !== 'public';
  const mockAuthor = viewed ? mockDb.authorForUser(viewed.id) : undefined;
  const author = isOwner
    ? (myAuthor === undefined ? mockAuthor : myAuthor)
    : mockAuthor;

  useEffect(() => {
    if (!isOwner || !user) {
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
  }, [isOwner, user, isMock]);

  useEffect(() => {
    if (user && isOwn) setName(user.display_name);
  }, [user?.display_name, isOwn, user]);

  useEffect(() => {
    if (author?.status === 'approved') setBio(author.bio ?? '');
    else setBio('');
  }, [author?.id, author?.status, author?.bio]);

  useEffect(() => {
    setPenName(author?.status === 'approved' ? author.display_name ?? '' : '');
  }, [author?.id, author?.status, author?.display_name]);

  function reloadCollectionLook() {
    // TWILIGHT_COLLECTION_HIDDEN
    if (TWILIGHT_COLLECTION_HIDDEN) {
      setCollectionLook(null);
      return;
    }
    const id = viewed?.id;
    if (!id || !api.collectionGetPublicEquipment) {
      setCollectionLook(null);
      return;
    }
    api.collectionGetPublicEquipment(id)
      .then((eq) => setCollectionLook(eq))
      .catch(() => setCollectionLook(null));
  }

  useEffect(() => {
    // TWILIGHT_COLLECTION_HIDDEN — skip public equipment fetch while UI-hidden
    if (TWILIGHT_COLLECTION_HIDDEN) {
      setCollectionLook(null);
      return;
    }
    const id = viewed?.id;
    if (!id || !api.collectionGetPublicEquipment) {
      setCollectionLook(null);
      return;
    }
    let cancelled = false;
    api.collectionGetPublicEquipment(id)
      .then((eq) => { if (!cancelled) setCollectionLook(eq); })
      .catch(() => { if (!cancelled) setCollectionLook(null); });
    return () => { cancelled = true; };
  }, [viewed?.id]);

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
      notifyCode('VAL-011');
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
      notifyError(err);
    } finally {
      setNameBusy(false);
    }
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
      await api.updateProfile({
        display_name: user.display_name,
        ...(kind === 'avatar' ? { avatar_blob: blob } : { banner_blob: blob }),
      });
      await refresh();
      toast.ok(kind === 'avatar' ? 'เปลี่ยนรูปโปรไฟล์แล้ว' : 'เปลี่ยนภาพพื้นหลังแล้ว');
    } catch (err) {
      notifyError(err);
    } finally {
      setImageBusy(null);
    }
  }

  async function clearBanner() {
    if (!user) return;
    setImageBusy('banner');
    try {
      await api.updateProfile({ display_name: user.display_name, clear_banner: true });
      await refresh();
      toast.ok('ลบภาพพื้นหลังแล้ว');
    } catch (err) {
      notifyError(err);
    } finally {
      setImageBusy(null);
    }
  }

  /** Pen name = authors.display_name (shown on every work card), not the account name above. */
  async function savePenName() {
    if (!api.updateAuthorProfile || author?.status !== 'approved') return;
    const next = normalizePenName(penName);
    if (next === normalizePenName(author.display_name ?? '')) {
      setPenName(author.display_name ?? '');
      return;
    }
    if (!isValidPenName(next)) {
      notifyCode('WRT-015');
      setPenName(author.display_name ?? '');
      return;
    }
    setPenNameBusy(true);
    try {
      const saved = await api.updateAuthorProfile({ display_name: next });
      setMyAuthor((prev) => (prev ? { ...prev, display_name: saved.display_name } : prev));
      setPenName(saved.display_name ?? '');
      toast.ok('เปลี่ยนนามปากกาแล้ว · อัปเดตบนทุกเรื่องของคุณ');
    } catch (e) {
      setPenName(author.display_name ?? '');
      notifyError(e);
    } finally {
      setPenNameBusy(false);
    }
  }

  async function saveBio() {
    if (!api.updateAuthorProfile || author?.status !== 'approved') return;
    const nextBio = bio.trim();
    const prevBio = (author.bio ?? '').trim();
    if (nextBio === prevBio) return;
    if (nextBio.length > 2000) {
      notifyCode('WRT-014');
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
      notifyError(e);
    } finally {
      setBioBusy(false);
    }
  }

  if (loading) {
    return <PageLoading variant="full" label="กำลังโหลดโปรไฟล์…" />;
  }

  if (!viewed && publicLookup?.slug !== slug) {
    return <PageLoading variant="full" label="กำลังโหลดโปรไฟล์สาธารณะ…" />;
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
  const cardBannerUrl = profile.banner_url?.trim()
    || (author?.status === 'approved' ? (author.banner_url?.trim() || '') : '');
  // TWILIGHT_COLLECTION_HIDDEN
  const collectionBgUrl = TWILIGHT_COLLECTION_HIDDEN
    ? ''
    : (!cardBannerUrl ? (collectionLook?.background_preview_url?.trim() || '') : '');
  const cardBannerStyle = {
    ...(cardBannerUrl
      ? { ['--profile-card-banner' as string]: `url(${JSON.stringify(cardBannerUrl)})` }
      : {}),
    ...(collectionBgUrl
      ? { ['--collection-bg' as string]: `url(${JSON.stringify(collectionBgUrl)})` }
      : {}),
  } as CSSProperties;

  if (!isOwn) {
    const publicName = /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(profile.display_name)
      ? profile.display_name.split('@')[0] : profile.display_name;
    const publicSlug = publicLookup?.slug === slug ? (publicLookup.profile?.slug || handle) : handle;
    const creatorId = publicLookup?.slug === slug ? publicLookup.profile?.author_id : (author?.status === 'approved' ? author.id : null);
    return (
      <div className="author-page reader-public-page">
        <div className={`author-banner${cardBannerUrl ? ' has-image' : ''}`}
          style={cardBannerUrl ? { ['--author-banner' as string]: `url(${JSON.stringify(cardBannerUrl)})` } : undefined}>
          <Link className="icon-btn author-page-back" to={isOwner && user ? profilePathFor(user) : '/'} aria-label={isOwner ? 'กลับไปหน้าโปรไฟล์ของฉัน' : 'กลับหน้าแรก'}>
            <IconBack size={20} />
          </Link>
        </div>
        <div className="author-page-frame author-profile-head">
          <div className="author-identity">
            <div className="author-av-slot">
              <UserAvatar name={publicName} src={profile.avatar_url ?? null} className="author-page-av" size={112} />
            </div>
            <div className="author-profile-main">
              <h1 className="author-page-name">{publicName}</h1>
              <span className="author-handle">@{publicSlug}</span>
              {profile.bio ? <p className="author-page-bio">{profile.bio}</p> : <p className="author-page-bio">นักอ่านบน Stock Comic</p>}
            </div>
            <div className="reader-public-role">นักอ่าน</div>
          </div>
        </div>
        <div className="author-page-body">
          <div className="author-page-frame reader-public-content">
            {creatorId ? (
              <Link to={`/authors/${creatorId}`} className="btn btn-primary">ดูโปรไฟล์ Creator และผลงาน</Link>
            ) : isOwner ? (
              <Link to="/me/settings" className="btn btn-ghost">แก้ไขโปรไฟล์ของฉัน</Link>
            ) : null}
          </div>
        </div>
      </div>
    );
  }

  function renderIdentity(opts?: { editable?: boolean }) {
    const editable = Boolean(opts?.editable && isOwn);
    return (
      <>
        <div className="profile-id">
          <div className="profile-av-wrap">
            <UserAvatar
              name={editable ? (name || profile.display_name) : profile.display_name}
              src={profile.avatar_url ?? null}
              className="profile-av"
            />
            {isOwn && (
              <label
                className={`profile-av-edit${imageBusy ? ' is-busy' : ''}`}
                tabIndex={imageBusy ? -1 : 0}
                aria-label="เปลี่ยนรูปโปรไฟล์"
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    e.currentTarget.querySelector('input')?.click();
                  }
                }}
              >
                {imageBusy === 'avatar' ? 'กำลังอัปโหลด…' : 'เปลี่ยนรูป'}
                <input type="file" accept="image/*" hidden disabled={Boolean(imageBusy)} onChange={(e) => { void changeImage('avatar', e.target.files?.[0] ?? null); e.target.value = ''; }} />
              </label>
            )}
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

  const publicProfileTo = `/u/${profile.id}?view=public`;

  const cardToolbar = isOwn ? (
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

  const imageActions = isOwn ? (
    <div className="profile-image-actions">
      <label
        className={`profile-image-action${imageBusy ? ' is-busy' : ''}`}
        tabIndex={imageBusy ? -1 : 0}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            e.currentTarget.querySelector('input')?.click();
          }
        }}
      >
        <IconImage size={15} />
        {imageBusy === 'banner' ? 'กำลังอัปโหลด…' : 'เปลี่ยนพื้นหลัง'}
        <input type="file" accept="image/*" hidden disabled={Boolean(imageBusy)} onChange={(e) => { void changeImage('banner', e.target.files?.[0] ?? null); e.target.value = ''; }} />
      </label>
      {profile.banner_url && (
        <button type="button" className="profile-image-action" disabled={Boolean(imageBusy)} onClick={() => { void clearBanner(); }}>
          ลบพื้นหลัง
        </button>
      )}
    </div>
  ) : null;

  const canEditCreatorProfile = Boolean(
    isOwn && author?.status === 'approved' && api.updateAuthorProfile,
  );

  const cardCreatorFields = canEditCreatorProfile ? (
    <div className="profile-card-creator-fields">
      <label className="profile-card-bio-label" htmlFor="profile-card-pen-name">นามปากกา (แสดงบนทุกเรื่อง)</label>
      <input
        id="profile-card-pen-name"
        className="profile-card-bio"
        value={penName}
        onChange={(e) => setPenName(e.target.value)}
        onBlur={() => { void savePenName(); }}
        onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
        maxLength={PEN_NAME_MAX}
        disabled={penNameBusy}
        placeholder="นามปากกาที่ผู้อ่านจะเห็น"
        autoComplete="off"
      />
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
      {/* TWILIGHT_COLLECTION_HIDDEN */}
      {!TWILIGHT_COLLECTION_HIDDEN && (
        <button
          type="button"
          className="btn btn-ghost profile-card-look-btn"
          onClick={() => setLookPickerOpen(true)}
        >
          <IconImage size={18} />
          <span>เลือกรูป / ของตกแต่ง</span>
        </button>
      )}
    </div>
  ) : null;

  return (
    <div className="profile-page">
      {/* TWILIGHT_COLLECTION_HIDDEN */}
      {!TWILIGHT_COLLECTION_HIDDEN && (
        <ProfileLookPickerModal
          open={lookPickerOpen}
          onClose={() => setLookPickerOpen(false)}
          onSaved={reloadCollectionLook}
        />
      )}
      <div className="profile-frame">
        <aside className="profile-rail">
          <div
            className={`profile-rail-card${cardBannerUrl ? ' has-banner' : ''}${collectionBgUrl ? ' has-collection-bg' : ''}${publicProfileTo && isOwn ? ' has-toolbar' : ''}`}
            style={cardBannerStyle}
          >
            {cardToolbar}
            {renderIdentity({ editable: true })}
            {imageActions}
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
            className={`profile-hero profile-hero-mobile${cardBannerUrl ? ' has-banner' : ''}${collectionBgUrl ? ' has-collection-bg' : ''}${isOwn ? ' has-toolbar' : ''}`}
            style={cardBannerStyle}
          >
            {cardToolbar}
            <div className="profile-hero-inner">{renderIdentity()}{imageActions}</div>
          </header>

          <div className="profile-sheet">
            {isOwn ? (
              <>
                <div className="profile-sheet-top profile-sheet-top-mobile">
                  <div className="profile-sheet-top-row">
                    <ThemeToggle />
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
                    {cardCreatorFields}
                  </div>
                </div>

                {quickNav}

                <div className="profile-panels">
                  <section className="profile-section">
                    <h2 className="profile-section-title">บัญชี</h2>
                    <nav className="profile-links">
                      <ProfileLink to="/me/settings" icon={<IconImage size={18} />} label="รูปโปรไฟล์และพื้นหลัง" hint="เปลี่ยนหรือลบรูปของบัญชี" />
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
