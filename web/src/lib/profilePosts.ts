import type { ProfilePost, ProfilePostComment, ProfilePostImage, ProfilePostStatus } from './types';

export const PROFILE_POST_BUCKET = 'profile-posts';
export const PROFILE_POST_BODY_MAX = 2000;
export const PROFILE_POST_COMMENT_MAX = 1000;
export const PROFILE_POST_IMAGE_MAX = 10;

export function profilePostPublicPath(profileId: string, postId: string): string {
  return `/u/${encodeURIComponent(profileId)}?view=public&tab=posts&post=${encodeURIComponent(postId)}`;
}

export function asProfilePostStatus(value: unknown): ProfilePostStatus {
  const st = String(value ?? 'visible');
  return st === 'hidden' || st === 'deleted' ? st : 'visible';
}

export function mapProfilePost(
  row: Record<string, unknown>,
  urlFor: (path: string) => string,
): ProfilePost {
  const imagesRaw = Array.isArray(row.images) ? row.images : [];
  const images: ProfilePostImage[] = imagesRaw.map((item, index) => {
    const img = (item ?? {}) as Record<string, unknown>;
    const path = String(img.storage_path ?? img.url ?? '');
    return {
      id: String(img.id ?? `${path}-${index}`),
      storage_path: path,
      url: path.startsWith('data:') || path.startsWith('blob:') || path.startsWith('http')
        ? path
        : urlFor(path),
      sort_order: Number(img.sort_order ?? index),
    };
  });
  return {
    id: String(row.id ?? ''),
    profile_id: String(row.profile_id ?? ''),
    author_id: String(row.author_id ?? ''),
    display_name: String(row.display_name ?? 'ผู้อ่าน'),
    avatar_url: row.avatar_url ? String(row.avatar_url) : null,
    body: String(row.body ?? ''),
    status: asProfilePostStatus(row.status),
    created_at: String(row.created_at ?? ''),
    updated_at: String(row.updated_at ?? row.created_at ?? ''),
    like_count: Number(row.like_count ?? 0),
    liked_by_me: Boolean(row.liked_by_me),
    comment_count: Number(row.comment_count ?? 0),
    images,
  };
}

export function mapProfilePostComment(row: Record<string, unknown>): ProfilePostComment {
  return {
    id: String(row.id ?? ''),
    post_id: String(row.post_id ?? ''),
    user_id: String(row.user_id ?? ''),
    parent_id: row.parent_id ? String(row.parent_id) : null,
    display_name: String(row.display_name ?? 'ผู้อ่าน'),
    avatar_url: row.avatar_url ? String(row.avatar_url) : null,
    body: String(row.body ?? ''),
    status: asProfilePostStatus(row.status),
    created_at: String(row.created_at ?? ''),
  };
}

export function profilePostImageExt(mime: string): 'webp' | 'jpg' | 'png' {
  if (mime === 'image/png') return 'png';
  if (mime === 'image/jpeg') return 'jpg';
  return 'webp';
}
