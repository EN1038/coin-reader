import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { api } from '../lib/supabase';
import type { Author } from '../lib/types';
import { PageLoading } from '../components/PageLoading';
import { PublicProfileView } from '../components/PublicProfileView';
import { useItemSeo } from '../lib/clientSeo';
import { profileSlugFor } from '../lib/profileSlug';

/**
 * Legacy `/authors/:authorId` — redirect to unified `/u/:userId` when possible.
 * Falls back to PublicProfileView if user_id is missing.
 */
export function AuthorPage() {
  const { authorId } = useParams();
  const nav = useNavigate();
  const [author, setAuthor] = useState<Author | null>(null);
  const [loading, setLoading] = useState(true);

  const seoAuthor = author?.id === authorId ? author : null;
  useItemSeo(
    seoAuthor ? '/authors/' + encodeURIComponent(seoAuthor.id) : undefined,
    seoAuthor?.display_name,
    seoAuthor?.bio,
    !loading && !seoAuthor,
  );

  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (!authorId) return;
      setLoading(true);
      let a: Author | null = null;
      try {
        if (api.getAuthorPublic) a = await api.getAuthorPublic(authorId);
      } catch {
        a = null;
      }
      if (!a) {
        const all = await api.listWorks({}).catch(() => []);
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
      if (a?.user_id) {
        nav(`/u/${a.user_id}`, { replace: true });
        return;
      }
      setAuthor(a);
      setLoading(false);
    })();
    return () => { cancelled = true; };
  }, [authorId, nav]);

  if (loading) {
    return (
      <div className="author-page">
        <PageLoading variant="full" label="กำลังโหลดโปรไฟล์…" />
      </div>
    );
  }

  if (!author) {
    return (
      <div className="author-page">
        <div className="author-page-empty">
          <p>ไม่พบโปรไฟล์</p>
          <button type="button" className="btn btn-primary" onClick={() => nav(-1)}>กลับ</button>
        </div>
      </div>
    );
  }

  const handleUser = author.user_id
    ? { id: author.user_id, email: author.profile_email || '', display_name: author.profile_display_name || author.display_name }
    : null;
  const handle = handleUser ? profileSlugFor(handleUser) : author.display_name.replace(/\s+/g, '');

  return (
    <PublicProfileView
      authorId={author.id}
      profileId={author.user_id}
      header={{
        displayName: author.display_name,
        handle,
        bio: author.bio,
        avatarUrl: author.avatar_url,
        bannerUrl: author.banner_url,
      }}
    />
  );
}
