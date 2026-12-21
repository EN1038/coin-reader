import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { createPortal } from 'react-dom';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../lib/supabase';
import type { ProfilePost, ProfilePostComment } from '../lib/types';
import {
  PROFILE_POST_BODY_MAX,
  PROFILE_POST_COMMENT_MAX,
  PROFILE_POST_IMAGE_MAX,
} from '../lib/profilePosts';
import { useApp } from '../context/AppContext';
import { notifyError } from '../lib/errors';
import { toast } from './Toast';
import { TextArea } from './TextInput';
import { UserAvatar } from './UserAvatar';
import {
  IconChat,
  IconChevronLeft,
  IconChevronRight,
  IconFlag,
  IconHeart,
  IconImage,
  IconPencil,
  IconTrash,
  IconX,
} from './icons';

function timeAgo(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime();
  const mins = Math.floor(diff / 60_000);
  if (!Number.isFinite(mins) || mins < 1) return 'เมื่อสักครู่';
  if (mins < 60) return `${mins} นาที`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours} ชม.`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days} วัน`;
  return new Date(iso).toLocaleDateString('th-TH');
}

function loginNext(): string {
  return `/auth/login?next=${encodeURIComponent(window.location.pathname + window.location.search)}`;
}

function ProfilePostImages({
  post,
  onOpen,
}: {
  post: ProfilePost;
  onOpen: (index: number) => void;
}) {
  const images = post.images;
  if (!images.length) return null;
  const count = images.length;
  const layout = count === 1 ? 'one' : count === 2 ? 'two' : count === 3 ? 'three' : count === 4 ? 'four' : 'many';
  const shown = layout === 'many' ? images.slice(0, 5) : images;
  const extra = count > 5 ? count - 5 : 0;

  return (
    <div className={`profile-post-grid is-${layout}`} aria-label={`รูปในโพสต์ ${count} รูป`}>
      {shown.map((img, index) => (
        <button
          key={img.id}
          type="button"
          className="profile-post-tile"
          onClick={() => onOpen(index)}
          aria-label={`ดูรูปที่ ${index + 1}`}
        >
          <img src={img.url} alt="" />
          {extra > 0 && index === shown.length - 1 ? <span className="profile-post-more">+{extra}</span> : null}
        </button>
      ))}
    </div>
  );
}

function CommentThread({
  post,
  profileId,
  comments,
  onChanged,
}: {
  post: ProfilePost;
  profileId: string;
  comments: ProfilePostComment[];
  onChanged: () => void;
}) {
  const { user } = useApp();
  const nav = useNavigate();
  const [draft, setDraft] = useState('');
  const [replyTo, setReplyTo] = useState<ProfilePostComment | null>(null);
  const [busy, setBusy] = useState(false);

  const roots = comments.filter((c) => !c.parent_id);
  const repliesOf = (id: string) => comments.filter((c) => c.parent_id === id);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!user) {
      nav(loginNext());
      return;
    }
    const body = draft.trim();
    if (!body) {
      toast.error('กรุณาเขียนความคิดเห็น');
      return;
    }
    setBusy(true);
    try {
      await api.addProfilePostComment(post.id, body, replyTo?.id ?? null);
      setDraft('');
      setReplyTo(null);
      onChanged();
    } catch (err) {
      notifyError(err);
    } finally {
      setBusy(false);
    }
  }

  async function remove(comment: ProfilePostComment) {
    if (!window.confirm('ลบความคิดเห็นนี้?')) return;
    try {
      await api.deleteProfilePostComment(comment.id);
      onChanged();
    } catch (err) {
      notifyError(err);
    }
  }

  async function report(comment: ProfilePostComment) {
    if (!user) {
      nav(loginNext());
      return;
    }
    const reason = window.prompt('เหตุผลที่รายงานความคิดเห็นนี้');
    if (reason == null) return;
    if (!reason.trim()) {
      toast.error('กรุณาระบุเหตุผล');
      return;
    }
    try {
      await api.reportProfilePost({ reason: reason.trim(), commentId: comment.id });
      toast.ok('ส่งรายงานแล้ว');
    } catch (err) {
      notifyError(err);
    }
  }

  function renderComment(comment: ProfilePostComment, nested = false) {
    const canDelete = Boolean(user && (user.id === comment.user_id || user.id === profileId));
    return (
      <div key={comment.id} className={`profile-post-comment${nested ? ' is-reply' : ''}`}>
        <UserAvatar name={comment.display_name} src={comment.avatar_url} size={32} />
        <div className="profile-post-comment-body">
          <div className="profile-post-comment-bubble">
            <Link to={`/u/${comment.user_id}?view=public`} className="profile-post-comment-name">
              {comment.display_name}
            </Link>
            <p>{comment.body}</p>
          </div>
          <div className="profile-post-comment-meta">
            <span>{timeAgo(comment.created_at)}</span>
            {!nested ? (
              <button type="button" onClick={() => {
                if (!user) { nav(loginNext()); return; }
                setReplyTo(comment);
              }}>
                ตอบกลับ
              </button>
            ) : null}
            {canDelete ? (
              <button type="button" onClick={() => { void remove(comment); }}>ลบ</button>
            ) : null}
            {user?.id !== comment.user_id ? (
              <button type="button" onClick={() => { void report(comment); }}>รายงาน</button>
            ) : null}
          </div>
          {repliesOf(comment.id).map((reply) => renderComment(reply, true))}
        </div>
      </div>
    );
  }

  return (
    <div className="profile-post-comments">
      <div className="profile-post-comment-list">
        {roots.length ? roots.map((c) => renderComment(c)) : (
          <p className="profile-post-empty-comments">ยังไม่มีความคิดเห็น</p>
        )}
      </div>
      <form className="profile-post-comment-form" onSubmit={(e) => { void submit(e); }}>
        {replyTo ? (
          <div className="profile-post-replying">
            <span>ตอบกลับ {replyTo.display_name}</span>
            <button type="button" onClick={() => setReplyTo(null)} aria-label="ยกเลิกการตอบกลับ">
              <IconX size={14} />
            </button>
          </div>
        ) : null}
        <TextArea
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          rows={2}
          maxLength={PROFILE_POST_COMMENT_MAX}
          placeholder={user ? 'เขียนความคิดเห็น…' : 'เข้าสู่ระบบเพื่อแสดงความคิดเห็น'}
          aria-label="ความคิดเห็น"
          onFocus={() => {
            if (!user) nav(loginNext());
          }}
        />
        <button type="submit" className="btn btn-primary btn-sm" disabled={busy}>
          {busy ? 'กำลังส่ง…' : 'ส่ง'}
        </button>
      </form>
    </div>
  );
}

function PostViewer({
  post,
  profileId,
  startIndex,
  onClose,
  onPostChange,
}: {
  post: ProfilePost;
  profileId: string;
  startIndex: number;
  onClose: () => void;
  onPostChange: (post: ProfilePost) => void;
}) {
  const [index, setIndex] = useState(startIndex);
  const [comments, setComments] = useState<ProfilePostComment[]>([]);
  const touchX = useRef<number | null>(null);
  const images = post.images;
  const current = images[index] ?? images[0];

  async function reloadComments() {
    try {
      const rows = await api.listProfilePostComments(post.id);
      setComments(rows);
      onPostChange({ ...post, comment_count: rows.length });
    } catch (err) {
      notifyError(err);
    }
  }

  useEffect(() => {
    void reloadComments();
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose();
      if (e.key === 'ArrowRight') setIndex((i) => Math.min(images.length - 1, i + 1));
      if (e.key === 'ArrowLeft') setIndex((i) => Math.max(0, i - 1));
    }
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener('keydown', onKey);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [post.id]);

  return createPortal(
    <div className="profile-post-viewer" role="dialog" aria-modal="true" aria-label="ดูโพสต์">
      <button type="button" className="profile-post-viewer-close" onClick={onClose} aria-label="ปิด">
        <IconX size={22} />
      </button>
      <div
        className="profile-post-viewer-stage"
        onTouchStart={(e) => { touchX.current = e.changedTouches[0]?.clientX ?? null; }}
        onTouchEnd={(e) => {
          const start = touchX.current;
          const end = e.changedTouches[0]?.clientX;
          touchX.current = null;
          if (start == null || end == null || images.length < 2) return;
          const delta = end - start;
          if (delta < -40) setIndex((i) => Math.min(images.length - 1, i + 1));
          if (delta > 40) setIndex((i) => Math.max(0, i - 1));
        }}
      >
        {current ? <img src={current.url} alt="" /> : <p className="profile-post-viewer-text">{post.body}</p>}
        {images.length > 1 ? (
          <>
            <button
              type="button"
              className="profile-post-viewer-nav is-prev"
              disabled={index <= 0}
              onClick={() => setIndex((i) => Math.max(0, i - 1))}
              aria-label="รูปก่อนหน้า"
            >
              <IconChevronLeft size={22} />
            </button>
            <button
              type="button"
              className="profile-post-viewer-nav is-next"
              disabled={index >= images.length - 1}
              onClick={() => setIndex((i) => Math.min(images.length - 1, i + 1))}
              aria-label="รูปถัดไป"
            >
              <IconChevronRight size={22} />
            </button>
            <span className="profile-post-viewer-count">{index + 1} / {images.length}</span>
          </>
        ) : null}
      </div>
      <aside className="profile-post-viewer-side">
        <div className="profile-post-viewer-author">
          <UserAvatar name={post.display_name} src={post.avatar_url} size={40} />
          <div>
            <strong>{post.display_name}</strong>
            <span>{timeAgo(post.created_at)}</span>
          </div>
        </div>
        {post.body ? <p className="profile-post-viewer-caption">{post.body}</p> : null}
        <CommentThread post={post} profileId={profileId} comments={comments} onChanged={() => { void reloadComments(); }} />
      </aside>
    </div>,
    document.body,
  );
}

function PostCard({
  post,
  profileId,
  onChange,
  onOpen,
}: {
  post: ProfilePost;
  profileId: string;
  onChange: (post: ProfilePost | null) => void;
  onOpen: (post: ProfilePost, index: number) => void;
}) {
  const { user } = useApp();
  const nav = useNavigate();
  const [openComments, setOpenComments] = useState(false);
  const [comments, setComments] = useState<ProfilePostComment[]>([]);
  const [editing, setEditing] = useState(false);
  const [editBody, setEditBody] = useState(post.body);
  const mine = user?.id === post.author_id;

  async function loadComments() {
    try {
      setComments(await api.listProfilePostComments(post.id));
    } catch (err) {
      notifyError(err);
    }
  }

  async function toggleLike() {
    if (!user) {
      nav(loginNext());
      return;
    }
    try {
      onChange(await api.toggleProfilePostLike(post.id));
    } catch (err) {
      notifyError(err);
    }
  }

  async function saveEdit() {
    try {
      const next = await api.updateProfilePost(post.id, editBody);
      onChange(next);
      setEditing(false);
      toast.ok('แก้ไขโพสต์แล้ว');
    } catch (err) {
      notifyError(err);
    }
  }

  async function remove() {
    if (!window.confirm('ลบโพสต์นี้?')) return;
    try {
      await api.deleteProfilePost(post.id);
      onChange(null);
      toast.ok('ลบโพสต์แล้ว');
    } catch (err) {
      notifyError(err);
    }
  }

  async function report() {
    if (!user) {
      nav(loginNext());
      return;
    }
    const reason = window.prompt('เหตุผลที่รายงานโพสต์นี้');
    if (reason == null) return;
    if (!reason.trim()) {
      toast.error('กรุณาระบุเหตุผล');
      return;
    }
    try {
      await api.reportProfilePost({ reason: reason.trim(), postId: post.id });
      toast.ok('ส่งรายงานแล้ว');
    } catch (err) {
      notifyError(err);
    }
  }

  return (
    <article className="profile-post-card">
      <header className="profile-post-head">
        <UserAvatar name={post.display_name} src={post.avatar_url} size={42} />
        <div>
          <Link to={`/u/${post.author_id}?view=public`}>{post.display_name}</Link>
          <span>{timeAgo(post.created_at)}</span>
        </div>
        <div className="profile-post-head-actions">
          {mine ? (
            <>
              <button type="button" className="icon-btn" aria-label="แก้ไขโพสต์" onClick={() => { setEditBody(post.body); setEditing(true); }}>
                <IconPencil size={16} />
              </button>
              <button type="button" className="icon-btn" aria-label="ลบโพสต์" onClick={() => { void remove(); }}>
                <IconTrash size={16} />
              </button>
            </>
          ) : (
            <button type="button" className="icon-btn" aria-label="รายงานโพสต์" onClick={() => { void report(); }}>
              <IconFlag size={16} />
            </button>
          )}
        </div>
      </header>

      {editing ? (
        <div className="profile-post-edit">
          <TextArea value={editBody} onChange={(e) => setEditBody(e.target.value)} rows={3} maxLength={PROFILE_POST_BODY_MAX} aria-label="แก้ไขโพสต์" />
          <div className="profile-post-edit-actions">
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEditing(false)}>ยกเลิก</button>
            <button type="button" className="btn btn-primary btn-sm" onClick={() => { void saveEdit(); }}>บันทึก</button>
          </div>
        </div>
      ) : post.body ? (
        <p className="profile-post-body">{post.body}</p>
      ) : null}

      <ProfilePostImages post={post} onOpen={(index) => onOpen(post, index)} />

      <div className="profile-post-actions">
        <button type="button" className={post.liked_by_me ? 'is-on' : undefined} onClick={() => { void toggleLike(); }}>
          <IconHeart size={18} />
          <span>{post.like_count > 0 ? post.like_count : 'ถูกใจ'}</span>
        </button>
        <button
          type="button"
          onClick={() => {
            const next = !openComments;
            setOpenComments(next);
            if (next) void loadComments();
          }}
        >
          <IconChat size={18} />
          <span>{post.comment_count > 0 ? `${post.comment_count} ความคิดเห็น` : 'แสดงความคิดเห็น'}</span>
        </button>
      </div>

      {openComments ? (
        <CommentThread
          post={post}
          profileId={profileId}
          comments={comments}
          onChanged={() => {
            void loadComments().then(() => undefined);
            void api.getProfilePost(post.id).then(onChange).catch(() => undefined);
          }}
        />
      ) : null}
    </article>
  );
}

export function ProfilePostFeed({
  profileId,
  profileName,
  profileAvatar,
  preview = false,
  focusPostId,
  onSeeAll,
}: {
  profileId: string;
  profileName: string;
  profileAvatar?: string | null;
  preview?: boolean;
  focusPostId?: string | null;
  onSeeAll?: () => void;
}) {
  const { user } = useApp();
  const canPost = user?.id === profileId;
  const [posts, setPosts] = useState<ProfilePost[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [body, setBody] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const [viewer, setViewer] = useState<{ post: ProfilePost; index: number } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const previews = useMemo(() => files.map((file) => URL.createObjectURL(file)), [files]);

  useEffect(() => () => { previews.forEach((url) => URL.revokeObjectURL(url)); }, [previews]);

  async function load() {
    setLoading(true);
    setLoadFailed(false);
    try {
      const rows = await api.listProfilePosts(profileId, { limit: preview ? 3 : 20 });
      setPosts(rows);
      if (focusPostId) {
        const found = rows.find((p) => p.id === focusPostId) ?? await api.getProfilePost(focusPostId).catch(() => null);
        if (found && found.profile_id === profileId) {
          setViewer({ post: found, index: 0 });
          if (!rows.some((p) => p.id === found.id)) setPosts((prev) => [found, ...prev]);
        }
      }
    } catch (err) {
      notifyError(err);
      setPosts([]);
      setLoadFailed(true);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profileId, preview, focusPostId]);

  function pickFiles(list: FileList | null) {
    if (!list) return;
    const next = [...files, ...Array.from(list).filter((f) => f.type.startsWith('image/'))].slice(0, PROFILE_POST_IMAGE_MAX);
    if (files.length + list.length > PROFILE_POST_IMAGE_MAX) toast.info('แนบรูปได้สูงสุด 10 รูป');
    setFiles(next);
  }

  async function publish(e: FormEvent) {
    e.preventDefault();
    if (!canPost) return;
    if (!body.trim() && files.length === 0) {
      toast.error('เขียนข้อความหรือแนบรูปก่อนโพสต์');
      return;
    }
    setBusy(true);
    try {
      const created = await api.createProfilePost({ body, images: files });
      setPosts((prev) => [created, ...prev].slice(0, preview ? 3 : prev.length + 1));
      setBody('');
      setFiles([]);
      toast.ok('โพสต์แล้ว');
    } catch (err) {
      notifyError(err);
    } finally {
      setBusy(false);
    }
  }

  function replacePost(next: ProfilePost | null, id: string) {
    setPosts((prev) => (next ? prev.map((p) => (p.id === id ? next : p)) : prev.filter((p) => p.id !== id)));
    setViewer((cur) => {
      if (!cur || cur.post.id !== id) return cur;
      return next ? { ...cur, post: next } : null;
    });
  }

  return (
    <section className="profile-post-feed" aria-label="โพสต์">
      {preview ? (
        <div className="author-sec-head">
          <h2>โพสต์ล่าสุด</h2>
          {onSeeAll ? (
            <button type="button" className="btn btn-ghost btn-sm" onClick={onSeeAll}>ดูทั้งหมด</button>
          ) : null}
        </div>
      ) : null}

      {canPost ? (
        <form className="profile-post-composer" onSubmit={(e) => { void publish(e); }}>
          <UserAvatar name={profileName} src={profileAvatar ?? user?.avatar_url ?? null} size={42} />
          <div className="profile-post-composer-main">
            <TextArea
              value={body}
              onChange={(e) => setBody(e.target.value)}
              rows={3}
              maxLength={PROFILE_POST_BODY_MAX}
              placeholder={`คุณกำลังคิดอะไรอยู่, ${profileName}?`}
              aria-label="ข้อความโพสต์"
            />
            {previews.length ? (
              <div className="profile-post-picked">
                {previews.map((url, index) => (
                  <button
                    key={url}
                    type="button"
                    className="profile-post-picked-item"
                    onClick={() => setFiles((prev) => prev.filter((_, i) => i !== index))}
                    aria-label={`เอา รูปที่ ${index + 1} ออก`}
                  >
                    <img src={url} alt="" />
                    <span><IconX size={12} /></span>
                  </button>
                ))}
              </div>
            ) : null}
            <div className="profile-post-composer-bar">
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => fileRef.current?.click()}>
                <IconImage size={16} />
                <span>รูปภาพ {files.length ? `(${files.length}/10)` : ''}</span>
              </button>
              <input
                ref={fileRef}
                type="file"
                accept="image/*"
                multiple
                hidden
                onChange={(e) => { pickFiles(e.target.files); e.target.value = ''; }}
              />
              <button type="submit" className="btn btn-primary btn-sm" disabled={busy}>
                {busy ? 'กำลังโพสต์…' : 'โพสต์'}
              </button>
            </div>
          </div>
        </form>
      ) : null}

      {loading ? (
        <p className="author-page-works-empty">กำลังโหลดโพสต์…</p>
      ) : loadFailed ? (
        <p className="author-page-works-empty">โหลดโพสต์ไม่สำเร็จ</p>
      ) : posts.length === 0 ? (
        <p className="author-page-works-empty">{canPost ? 'ยังไม่มีโพสต์ เริ่มโพสต์แรกได้เลย' : 'ยังไม่มีโพสต์'}</p>
      ) : (
        <div className="profile-post-list">
          {posts.map((post) => (
            <PostCard
              key={post.id}
              post={post}
              profileId={profileId}
              onChange={(next) => replacePost(next, post.id)}
              onOpen={(p, index) => setViewer({ post: p, index })}
            />
          ))}
        </div>
      )}

      {viewer ? (
        <PostViewer
          post={viewer.post}
          profileId={profileId}
          startIndex={viewer.index}
          onClose={() => setViewer(null)}
          onPostChange={(next) => replacePost(next, next.id)}
        />
      ) : null}
    </section>
  );
}
