import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../lib/supabase';
import type { ReaderComment } from '../lib/types';
import { useApp } from '../context/AppContext';
import { relativeTime } from '../lib/format';
import { toast } from './Toast';
import { UserAvatar } from './UserAvatar';
import { IconChat, IconEyeOff, IconHeart, IconTrash } from './icons';
import { notifyError, notifyCode } from '../lib/errors';

type CommentThreadProps = {
  chapterId?: string;
  workId?: string;
  /** Override login redirect (defaults to current path) */
  loginNext?: string;
  /** Sync comment count to parent (e.g. series tab badge) */
  onCountChange?: (count: number) => void;
};

export function CommentThread({
  chapterId,
  workId,
  loginNext,
  onCountChange,
}: CommentThreadProps) {
  const { user, isMock } = useApp();
  const nav = useNavigate();
  const [rows, setRows] = useState<ReaderComment[]>([]);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);
  const [modBusyId, setModBusyId] = useState<string | null>(null);

  const scope = workId ? 'work' : 'chapter';
  const nextPath = loginNext || (typeof window !== 'undefined' ? window.location.pathname : '/');

  useEffect(() => {
    let cancelled = false;
    const load = scope === 'work' && workId
      ? api.listWorkComments(workId)
      : chapterId
        ? api.listComments(chapterId)
        : Promise.resolve([] as ReaderComment[]);
    load
      .then((list) => {
        if (!cancelled) setRows(list);
      })
      .catch(() => {
        if (!cancelled) setRows([]);
      });
    return () => { cancelled = true; };
  }, [chapterId, workId, scope, user]);

  useEffect(() => {
    onCountChange?.(rows.length);
  }, [rows.length, onCountChange]);

  useEffect(() => {
    if (!user) {
      setIsAdmin(false);
      return;
    }
    if (isMock) {
      setIsAdmin(true);
      return;
    }
    let cancelled = false;
    api.isAdmin()
      .then((ok) => { if (!cancelled) setIsAdmin(ok); })
      .catch(() => { if (!cancelled) setIsAdmin(false); });
    return () => { cancelled = true; };
  }, [user, isMock]);

  function requireLogin() {
    nav(`/auth/login?next=${encodeURIComponent(nextPath)}`);
  }

  async function send(e: React.FormEvent) {
    e.preventDefault();
    if (!user) {
      requireLogin();
      return;
    }
    if (!text.trim()) {
      notifyCode('VAL-021');
      return;
    }
    setBusy(true);
    try {
      const row = scope === 'work' && workId
        ? await api.addWorkComment(workId, text)
        : await api.addComment(chapterId!, text);
      setRows((list) => [row, ...list]);
      setText('');
      toast.ok('ส่งความเห็นแล้ว');
    } catch (err) {
      notifyError(err);
    } finally {
      setBusy(false);
    }
  }

  async function like(id: string) {
    if (!user) {
      requireLogin();
      return;
    }
    try {
      const next = await api.toggleCommentLike(id);
      setRows((list) => list.map((r) => (r.id === id ? next : r)));
    } catch (err) {
      notifyError(err);
    }
  }

  async function moderate(id: string, status: 'hidden' | 'deleted') {
    if (!api.setAdminCommentStatus) return;
    const ok = window.confirm(
      status === 'hidden' ? 'ปิดคอมเมนต์นี้จากสาธารณะ?' : 'ลบคอมเมนต์นี้?',
    );
    if (!ok) return;
    setModBusyId(id);
    try {
      await api.setAdminCommentStatus(
        id,
        status,
        status === 'hidden' ? 'ปิดจากหน้าคอมเมนต์' : 'ลบจากหน้าคอมเมนต์',
      );
      setRows((list) => list.filter((r) => r.id !== id));
      toast.ok(status === 'hidden' ? 'ปิดคอมเมนต์แล้ว' : 'ลบคอมเมนต์แล้ว');
    } catch (err) {
      notifyError(err);
    } finally {
      setModBusyId(null);
    }
  }

  const countLabel = scope === 'work'
    ? `${rows.length.toLocaleString('th-TH')} ความเห็นในเรื่องนี้`
    : `${rows.length.toLocaleString('th-TH')} ความเห็นในตอนนี้`;
  const placeholder = user
    ? (scope === 'work' ? 'แชร์ความคิดเห็นเกี่ยวกับเรื่องนี้…' : 'เขียนความเห็นเกี่ยวกับตอนนี้…')
    : 'เข้าสู่ระบบเพื่อคอมเมนต์';
  const emptyTitle = 'ยังไม่มีความคิดเห็น';
  const emptyBody = scope === 'work'
    ? 'เป็นคนแรกที่แบ่งปันความรู้สึกเกี่ยวกับเรื่องนี้'
    : 'เป็นคนแรกที่แบ่งปันความรู้สึกหลังอ่านตอนนี้';

  return (
    <section className="comment-block">
      <header className="comment-head">
        <span className="comment-head-ic" aria-hidden>
          <IconChat size={18} />
        </span>
        <div>
          <h2>ความคิดเห็น</h2>
          <p className="comment-head-sub">{countLabel}</p>
        </div>
      </header>

      {user ? (
        <form onSubmit={send} className="comment-form">
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={placeholder}
            rows={3}
            maxLength={1000}
            aria-label="ความเห็น"
          />
          <div className="comment-form-foot">
            <span className="comment-form-hint">{text.length}/1000</span>
            <button type="submit" className="btn btn-primary btn-sm" disabled={busy || !text.trim()}>
              {busy ? 'กำลังส่ง…' : 'ส่งความเห็น'}
            </button>
          </div>
        </form>
      ) : (
        <p className="comment-login-hint">
          <Link to={`/auth/login?next=${encodeURIComponent(nextPath)}`}>เข้าสู่ระบบ</Link>
          {' '}เพื่อแสดงความคิดเห็น
        </p>
      )}

      <div className="comment-list">
        {rows.length === 0 ? (
          <div className="comment-empty">
            <span className="comment-empty-ic" aria-hidden>
              <IconChat size={28} />
            </span>
            <strong>{emptyTitle}</strong>
            <p>{emptyBody}</p>
          </div>
        ) : (
          rows.map((c) => {
            const profileUrl = c.profile_available ? `/u/${c.user_id}` : null;
            return (
            <article
              key={c.id}
              className={`comment-item${c.comment_frame && c.comment_frame !== 'none' ? ` comment-frame-${c.comment_frame}` : ''}${c.banner_url ? ' has-profile-banner' : ''}`}
              style={c.banner_url ? { ['--comment-banner' as string]: `url(${JSON.stringify(c.banner_url)})` } : undefined}
            >
              {profileUrl ? <Link to={profileUrl} className="comment-avatar-link" aria-label={`ดูโปรไฟล์ ${c.display_name}`}><UserAvatar
                name={c.display_name}
                src={c.avatar_url}
                className="comment-avatar"
                size={36}
              /></Link> : <UserAvatar
                name={c.display_name}
                src={c.avatar_url}
                className="comment-avatar"
                size={36}
              />}
              <div className="comment-body">
                <div className="comment-meta">
                  <strong>{profileUrl ? <Link to={profileUrl}>{c.display_name}</Link> : c.display_name}</strong>
                  {c.comment_frame && c.comment_frame !== 'none' && (
                    <span className={`comment-rank-pill frame-${c.comment_frame}`}>{c.comment_frame}</span>
                  )}
                  <span>{relativeTime(c.created_at)}</span>
                </div>
                <p>{c.body}</p>
                <div className="comment-actions">
                  <button
                    type="button"
                    className={c.liked_by_me ? 'like-btn on' : 'like-btn'}
                    onClick={() => like(c.id)}
                    aria-pressed={c.liked_by_me}
                    aria-label="ถูกใจความเห็น"
                  >
                    <IconHeart size={14} />
                    <span>{c.like_count}</span>
                  </button>
                  {isAdmin && api.setAdminCommentStatus && (
                    <>
                      <button
                        type="button"
                        className="comment-mod-btn"
                        disabled={modBusyId === c.id}
                        onClick={() => moderate(c.id, 'hidden')}
                      >
                        <IconEyeOff size={14} />
                        <span>ปิด</span>
                      </button>
                      <button
                        type="button"
                        className="comment-mod-btn is-danger"
                        disabled={modBusyId === c.id}
                        onClick={() => moderate(c.id, 'deleted')}
                      >
                        <IconTrash size={14} />
                        <span>ลบ</span>
                      </button>
                    </>
                  )}
                </div>
              </div>
            </article>
          ); })
        )}
      </div>
    </section>
  );
}
