import { appErr } from '../errors/AppError';
import { mockDb } from './store';
import type { ProfilePost, ProfilePostComment, ProfilePostStatus } from '../types';
import type { AdminProfilePostCommentRow, AdminProfilePostRow } from '../api';
import {
  PROFILE_POST_BODY_MAX,
  PROFILE_POST_COMMENT_MAX,
  PROFILE_POST_IMAGE_MAX,
  profilePostPublicPath,
} from '../profilePosts';

type StoredPost = ProfilePost & { status: ProfilePostStatus };
type StoredComment = ProfilePostComment & { status: ProfilePostStatus };

const posts: StoredPost[] = [];
const comments: StoredComment[] = [];
const likes = new Map<string, Set<string>>();
const reports = new Set<string>();

function uid(): string {
  return crypto.randomUUID();
}

function requireUser() {
  const u = mockDb.getState().user;
  if (!u) throw appErr('AUTH-003', 401);
  return u;
}

function accountById(id: string) {
  const accounts = mockDb.getState().accounts;
  for (const row of Object.values(accounts)) {
    if (row.user.id === id) return row.user;
  }
  const me = mockDb.getState().user;
  return me?.id === id ? me : null;
}

function displayName(id: string): string {
  const user = accountById(id);
  const name = user?.display_name?.trim() || 'ผู้อ่าน';
  return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(name) ? name.split('@')[0] : name;
}

function avatarUrl(id: string): string | null {
  return accountById(id)?.avatar_url ?? null;
}

function likeSet(postId: string): Set<string> {
  let set = likes.get(postId);
  if (!set) {
    set = new Set();
    likes.set(postId, set);
  }
  return set;
}

function hydrate(post: StoredPost, viewerId?: string | null): ProfilePost {
  const set = likeSet(post.id);
  return {
    ...post,
    display_name: displayName(post.author_id),
    avatar_url: avatarUrl(post.author_id),
    like_count: set.size,
    liked_by_me: Boolean(viewerId && set.has(viewerId)),
    comment_count: comments.filter((c) => c.post_id === post.id && c.status === 'visible').length,
  };
}

function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') resolve(reader.result);
      else reject(new Error('อ่านไฟล์ไม่สำเร็จ'));
    };
    reader.onerror = () => reject(new Error('อ่านไฟล์ไม่สำเร็จ'));
    reader.readAsDataURL(file);
  });
}

function notify(userId: string, title: string, body: string, href: string) {
  mockDb.pushNotification({
    id: uid(),
    user_id: userId,
    kind: 'profile_post',
    title,
    body,
    href,
    created_at: new Date().toISOString(),
    read: false,
  });
}

export const mockProfilePosts = {
  list(profileId: string, opts?: { limit?: number; before?: string }): ProfilePost[] {
    const viewer = mockDb.getState().user?.id ?? null;
    const limit = Math.min(Math.max(opts?.limit ?? 20, 1), 50);
    return posts
      .filter((p) => p.profile_id === profileId && p.status === 'visible')
      .filter((p) => !opts?.before || p.created_at < opts.before)
      .filter((p) => p.body.trim() || p.images.length)
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
      .slice(0, limit)
      .map((p) => hydrate(p, viewer));
  },

  get(postId: string): ProfilePost {
    const post = posts.find((p) => p.id === postId);
    const viewer = mockDb.getState().user?.id ?? null;
    if (!post || (post.status !== 'visible' && post.author_id !== viewer)) throw appErr('CNT-001', 404);
    return hydrate(post, viewer);
  },

  async create(bodyRaw: string, images: File[] = []): Promise<ProfilePost> {
    const u = requireUser();
    const body = bodyRaw.trim();
    if (body.length > PROFILE_POST_BODY_MAX) throw appErr('VAL-013', 400);
    if (!body && images.length === 0) throw appErr('VAL-014', 400);
    if (images.length > PROFILE_POST_IMAGE_MAX) throw appErr('VAL-015', 400);
    const id = uid();
    const now = new Date().toISOString();
    const storedImages = [];
    for (let i = 0; i < images.length; i += 1) {
      const url = await fileToDataUrl(images[i]);
      storedImages.push({ id: uid(), storage_path: url, url, sort_order: i });
    }
    const post: StoredPost = {
      id,
      profile_id: u.id,
      author_id: u.id,
      display_name: displayName(u.id),
      avatar_url: u.avatar_url ?? null,
      body,
      status: 'visible',
      created_at: now,
      updated_at: now,
      like_count: 0,
      liked_by_me: false,
      comment_count: 0,
      images: storedImages,
    };
    posts.unshift(post);
    return hydrate(post, u.id);
  },

  update(postId: string, bodyRaw: string): ProfilePost {
    const u = requireUser();
    const post = posts.find((p) => p.id === postId && p.status !== 'deleted');
    if (!post) throw appErr('CNT-001', 404);
    if (post.author_id !== u.id) throw appErr('PERM-001', 403);
    const body = bodyRaw.trim();
    if (body.length > PROFILE_POST_BODY_MAX) throw appErr('VAL-013', 400);
    if (!body && post.images.length === 0) throw appErr('VAL-014', 400);
    post.body = body;
    post.updated_at = new Date().toISOString();
    return hydrate(post, u.id);
  },

  remove(postId: string) {
    const u = requireUser();
    const post = posts.find((p) => p.id === postId && p.status !== 'deleted');
    if (!post) throw appErr('CNT-001', 404);
    if (post.author_id !== u.id) throw appErr('PERM-001', 403);
    post.status = 'deleted';
  },

  toggleLike(postId: string): ProfilePost {
    const u = requireUser();
    const post = posts.find((p) => p.id === postId && p.status === 'visible');
    if (!post) throw appErr('CNT-001', 404);
    const set = likeSet(postId);
    if (set.has(u.id)) set.delete(u.id);
    else set.add(u.id);
    return hydrate(post, u.id);
  },

  listComments(postId: string): ProfilePostComment[] {
    const post = posts.find((p) => p.id === postId);
    if (!post) throw appErr('CNT-001', 404);
    const visibleParents = new Set(
      comments.filter((c) => c.post_id === postId && c.status === 'visible' && !c.parent_id).map((c) => c.id),
    );
    return comments
      .filter((c) => c.post_id === postId && c.status === 'visible')
      .filter((c) => !c.parent_id || visibleParents.has(c.parent_id))
      .sort((a, b) => a.created_at.localeCompare(b.created_at))
      .map((c) => ({
        ...c,
        display_name: displayName(c.user_id),
        avatar_url: avatarUrl(c.user_id),
      }));
  },

  addComment(postId: string, bodyRaw: string, parentId?: string | null): ProfilePostComment {
    const u = requireUser();
    const post = posts.find((p) => p.id === postId && p.status === 'visible');
    if (!post) throw appErr('CNT-001', 404);
    const body = bodyRaw.trim();
    if (body.length < 1 || body.length > PROFILE_POST_COMMENT_MAX) throw appErr('VAL-021', 400);
    if (parentId) {
      const parent = comments.find((c) => c.id === parentId && c.post_id === postId && c.status === 'visible');
      if (!parent || parent.parent_id) throw appErr('VAL-001', 400);
    }
    const row: StoredComment = {
      id: uid(),
      post_id: postId,
      user_id: u.id,
      parent_id: parentId ?? null,
      display_name: displayName(u.id),
      avatar_url: u.avatar_url ?? null,
      body,
      status: 'visible',
      created_at: new Date().toISOString(),
    };
    comments.push(row);
    const href = profilePostPublicPath(post.profile_id, post.id);
    if (!parentId && post.profile_id !== u.id) {
      notify(post.profile_id, `${displayName(u.id)} แสดงความคิดเห็นในโพสต์ของคุณ`, body, href);
    }
    if (parentId) {
      const parent = comments.find((c) => c.id === parentId);
      if (parent && parent.user_id !== u.id) {
        notify(parent.user_id, `${displayName(u.id)} ตอบกลับความคิดเห็นของคุณ`, body, href);
      }
    }
    return row;
  },

  removeComment(commentId: string) {
    const u = requireUser();
    const row = comments.find((c) => c.id === commentId && c.status !== 'deleted');
    if (!row) throw appErr('CNT-001', 404);
    const post = posts.find((p) => p.id === row.post_id);
    if (row.user_id !== u.id && post?.profile_id !== u.id) throw appErr('PERM-001', 403);
    row.status = 'deleted';
    for (const child of comments) {
      if (child.parent_id === commentId) child.status = 'deleted';
    }
  },

  report(reasonRaw: string, postId?: string, commentId?: string) {
    const u = requireUser();
    const reason = reasonRaw.trim();
    if (!reason || reason.length > 500) throw appErr('VAL-027', 400);
    if (Boolean(postId) === Boolean(commentId)) throw appErr('VAL-001', 400);
    const key = `${u.id}:${postId ?? ''}:${commentId ?? ''}`;
    reports.add(key);
  },

  adminListPosts(opts?: { status?: 'all' | ProfilePostStatus; q?: string; limit?: number }): AdminProfilePostRow[] {
    requireUser();
    const q = opts?.q?.trim().toLowerCase() ?? '';
    return posts
      .filter((p) => !opts?.status || opts.status === 'all' || p.status === opts.status)
      .filter((p) => !q || p.body.toLowerCase().includes(q) || displayName(p.author_id).toLowerCase().includes(q))
      .slice(0, opts?.limit ?? 100)
      .map((p) => ({
        id: p.id,
        profile_id: p.profile_id,
        author_id: p.author_id,
        display_name: displayName(p.author_id),
        body: p.body,
        status: p.status,
        created_at: p.created_at,
        like_count: likeSet(p.id).size,
        comment_count: comments.filter((c) => c.post_id === p.id && c.status === 'visible').length,
        image_count: p.images.length,
        report_count: 0,
      }));
  },

  adminSetPost(postId: string, status: ProfilePostStatus) {
    requireUser();
    const post = posts.find((p) => p.id === postId);
    if (!post) throw appErr('CNT-001', 404);
    post.status = status;
    return { id: post.id, status: post.status };
  },

  adminListComments(opts?: { status?: 'all' | ProfilePostStatus; q?: string; limit?: number }): AdminProfilePostCommentRow[] {
    requireUser();
    const q = opts?.q?.trim().toLowerCase() ?? '';
    return comments
      .filter((c) => !opts?.status || opts.status === 'all' || c.status === opts.status)
      .filter((c) => !q || c.body.toLowerCase().includes(q) || displayName(c.user_id).toLowerCase().includes(q))
      .slice(0, opts?.limit ?? 100)
      .map((c) => {
        const post = posts.find((p) => p.id === c.post_id);
        return {
          id: c.id,
          post_id: c.post_id,
          profile_id: post?.profile_id ?? '',
          user_id: c.user_id,
          display_name: displayName(c.user_id),
          body: c.body,
          status: c.status,
          created_at: c.created_at,
          report_count: 0,
        };
      });
  },

  adminSetComment(commentId: string, status: ProfilePostStatus) {
    requireUser();
    const row = comments.find((c) => c.id === commentId);
    if (!row) throw appErr('CNT-001', 404);
    row.status = status;
    return { id: row.id, status: row.status };
  },
};
