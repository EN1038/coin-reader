import { learnCategoryLabel, learnCoverUrl, type CreatorLearnPost } from '../lib/creatorLearn';
import { sanitizeRichHtml } from '../lib/richText';

export function CreatorLearnArticle({ post }: { post: CreatorLearnPost }) {
  const cover = learnCoverUrl(post);
  const html = sanitizeRichHtml(post.body_html, { allowImages: true, learnLayout: true });
  return (
    <article className="creator-learn-article">
      <div className="creator-learn-meta">
        <span>{learnCategoryLabel(post.category)}</span>
        <time dateTime={post.published_at || post.created_at}>
          {new Date(post.published_at || post.created_at).toLocaleDateString('th-TH', {
            year: 'numeric',
            month: 'long',
            day: 'numeric',
          })}
        </time>
      </div>
      <h2>{post.title}</h2>
      {post.excerpt ? <p className="creator-learn-lead">{post.excerpt}</p> : null}
      {cover ? <img className="creator-learn-cover" src={cover} alt="" /> : null}
      <div className="learn-body" dangerouslySetInnerHTML={{ __html: html }} />
    </article>
  );
}
