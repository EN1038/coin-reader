import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api } from '../lib/supabase';
import type { Author, Work } from '../lib/types';
import { IconBack, IconExternalLink, IconImage, IconUserPlus, IconX } from '../components/icons';
import { SeriesCard } from '../components/SeriesCard';
import { UserAvatar } from '../components/UserAvatar';
import { toast } from '../components/Toast';
import { useApp, errMessage } from '../context/AppContext';
import { formatCount } from '../lib/format';
import { PageLoading } from '../components/PageLoading';
import { optimizeImageFile } from '../lib/optimizeImage';
import { profilePathFor, profileSlugFor } from '../lib/profileSlug';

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

export function AuthorPage() {
  const { authorId } = useParams();
  const nav = useNavigate();
  const { user } = useApp();
  const bannerInputRef = useRef<HTMLInputElement>(null);
  const [author, setAuthor] = useState<Author | null>(null);
  const [works, setWorks] = useState<Work[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [bannerBusy, setBannerBusy] = useState(false);
  const [isOwner, setIsOwner] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (!authorId) return;
      setLoading(true);
      let a: Author | null = null;
      try {
        if (api.getAuthorPublic) {
          a = await api.getAuthorPublic(authorId);
        }
      } catch {
        a = null;
      }
      if (!a) {
        const all = await api.listWorks({ kind: 'manga' }).catch(() => [] as Work[]);
        const sample = all.find((w) => w.author_id === authorId);
        if (sample) {
          a = {
            id: sample.author_id,
            display_name: sample.author_name,
            avatar_url: sample.author_avatar_url ?? null,
            follower_count: 0,
            following: false,
          };
        }
      }
      if (cancelled) return;
      if (!a) {
        setAuthor(null);
        setWorks([]);
        setIsOwner(false);
        setLoading(false);
        return;
      }
      setAuthor(a);
      const list = (await api.listWorks({ kind: 'manga' }).catch(() => [] as Work[])).filter((w) => w.author_id === a!.id);
      if (!cancelled) {
        setWorks(list);
        setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [authorId]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (!user || !author) {
        setIsOwner(false);
        return;
      }
      try {
        const mine = await api.getMyAuthor();
        if (!cancelled) setIsOwner(Boolean(mine && mine.status === 'approved' && mine.id === author.id));
      } catch {
        if (!cancelled) setIsOwner(false);
      }
    })();
    return () => { cancelled = true; };
  }, [user, author]);

  async function toggleFollow() {
    if (!author) return;
    if (!user) {
      nav(`/auth/login?next=/authors/${author.id}`);
      return;
    }
    if (!api.followAuthor) {
      toast.error('ยังไม่รองรับการติดตาม');
      return;
    }
    setBusy(true);
    try {
      const r = await api.followAuthor(author.id);
      setAuthor({ ...author, following: r.following, follower_count: r.follower_count });
      toast.ok(r.following ? 'ติดตามแล้ว' : 'เลิกติดตามแล้ว');
    } catch (e) {
      toast.error(errMessage(e));
    } finally {
      setBusy(false);
    }
  }

  async function onPickBanner(file: File | undefined) {
    if (!file || !author || !api.updateAuthorBanner) return;
    setBannerBusy(true);
    try {
      const out = await optimizeImageFile(file, { maxEdge: 1920, quality: 0.82, maxBytes: 900_000 });
      const next = await api.updateAuthorBanner({ banner_blob: out.blob });
      setAuthor({ ...author, banner_url: next.banner_url ?? null });
      toast.ok('อัปเดตพื้นหลังแล้ว');
    } catch (e) {
      toast.error(errMessage(e));
    } finally {
      setBannerBusy(false);
      if (bannerInputRef.current) bannerInputRef.current.value = '';
    }
  }

  async function clearBanner() {
    if (!author || !api.updateAuthorBanner) return;
    setBannerBusy(true);
    try {
      const next = await api.updateAuthorBanner({ clear_banner: true });
      setAuthor({ ...author, banner_url: next.banner_url ?? null });
      toast.ok('ล้างพื้นหลังแล้ว');
    } catch (e) {
      toast.error(errMessage(e));
    } finally {
      setBannerBusy(false);
    }
  }

  if (loading) {
    return (
      <div className="author-page">
        <PageLoading variant="full" label="กำลังโหลดโปรไฟล์ Creator…" />
      </div>
    );
  }

  if (!author) {
    return (
      <div className="author-page">
        <div className="author-page-empty">
          <p>ไม่พบ Creator</p>
          <button type="button" className="btn btn-primary" onClick={() => nav(-1)}>กลับ</button>
        </div>
      </div>
    );
  }

  const chapterCount = works.reduce((n, w) => n + w.chapter_count, 0);
  const followers = author.follower_count ?? 0;
  const bannerUrl = author.banner_url?.trim() || '';
  const profileUser = author.user_id
    ? {
        id: author.user_id,
        email: author.profile_email || '',
        display_name: author.profile_display_name || author.display_name,
      }
    : null;
  const profilePath = profileUser ? profilePathFor(profileUser) : null;
  const profileHandle = profileUser ? `/${profileSlugFor(profileUser)}` : null;
  const portfolioUrl = author.portfolio_url?.trim() || '';

  return (
    <div className="author-page">
      <header
        className={`author-page-hero${bannerUrl ? ' has-banner' : ''}`}
        style={bannerUrl ? { ['--author-banner' as string]: `url(${JSON.stringify(bannerUrl)})` } : undefined}
      >
        <button
          type="button"
          className="icon-btn author-page-back"
          onClick={() => nav(-1)}
          aria-label="กลับ"
        >
          <IconBack size={20} />
        </button>

        {isOwner && api.updateAuthorBanner ? (
          <div className="author-page-banner-actions">
            <input
              ref={bannerInputRef}
              type="file"
              accept="image/*"
              hidden
              onChange={(e) => { void onPickBanner(e.target.files?.[0]); }}
            />
            <button
              type="button"
              className="btn btn-ghost btn-sm author-page-banner-btn"
              disabled={bannerBusy}
              onClick={() => bannerInputRef.current?.click()}
            >
              <IconImage size={16} />
              <span>{bannerBusy ? 'กำลังอัปโหลด…' : bannerUrl ? 'เปลี่ยนพื้นหลัง' : 'ตั้งพื้นหลัง'}</span>
            </button>
            {bannerUrl ? (
              <button
                type="button"
                className="btn btn-ghost btn-sm author-page-banner-btn"
                disabled={bannerBusy}
                onClick={() => { void clearBanner(); }}
                aria-label="ล้างพื้นหลัง"
              >
                <IconX size={16} />
                <span>ล้าง</span>
              </button>
            ) : null}
          </div>
        ) : null}

        <div className="author-page-frame">
          <div className="author-page-hero-inner">
            <UserAvatar
              name={author.display_name}
              src={author.avatar_url}
              className="author-page-av"
              size={104}
            />
            <div className="author-page-identity">
              <p className="author-page-eyebrow">นามปากกา</p>
              <h1 className="author-page-name">{author.display_name}</h1>
              {author.bio ? <p className="author-page-bio">{author.bio}</p> : null}
              {(profilePath || portfolioUrl) ? (
                <div className="author-page-links">
                  {profilePath && profileHandle ? (
                    <Link
                      to={profilePath}
                      className="author-page-profile-link"
                      title="ดูโปรไฟล์บน Stock Comic"
                    >
                      <IconExternalLink size={13} />
                      <span>{profileHandle}</span>
                    </Link>
                  ) : null}
                  {portfolioUrl ? (
                    <a
                      href={portfolioUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="author-page-profile-link"
                      title={portfolioUrl}
                    >
                      <IconExternalLink size={13} />
                      <span>{pageUrlLabel(portfolioUrl)}</span>
                    </a>
                  ) : null}
                </div>
              ) : null}
              {!isOwner ? (
                <button
                  type="button"
                  className={`btn author-page-follow ${author.following ? 'btn-ghost' : 'btn-primary'}`}
                  disabled={busy}
                  onClick={() => { void toggleFollow(); }}
                >
                  {!author.following && <IconUserPlus size={16} />}
                  <span>{author.following ? 'กำลังติดตาม' : 'ติดตาม'}</span>
                </button>
              ) : null}
            </div>
          </div>

          <div className="author-page-stats" aria-label="สถิติ">
            <div>
              <b>{works.length}</b>
              <span>เรื่อง</span>
            </div>
            <div>
              <b>{chapterCount}</b>
              <span>ตอน</span>
            </div>
            <div>
              <b>{formatCount(followers)}</b>
              <span>ผู้ติดตาม</span>
            </div>
          </div>
        </div>
      </header>

      <section className="author-page-works">
        <div className="author-page-frame">
          <div className="author-page-works-head">
            <h2>ผลงาน</h2>
            <span className="muted">{works.length} เรื่อง</span>
          </div>

          {works.length > 0 ? (
            <div className="cm-grid author-works-cm">
              {works.map((w) => <SeriesCard key={w.id} work={w} />)}
            </div>
          ) : (
            <p className="author-page-works-empty">ยังไม่มีผลงานที่เผยแพร่</p>
          )}
        </div>
      </section>
    </div>
  );
}
