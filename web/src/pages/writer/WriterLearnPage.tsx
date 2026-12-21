import { useEffect, useMemo, useState } from 'react';
import { Link, useOutletContext, useParams } from 'react-router-dom';
import { CreatorLearnArticle } from '../../components/CreatorLearnArticle';
import { IconChevronLeft, IconChevronRight } from '../../components/icons';
import { PageLoading } from '../../components/PageLoading';
import { SearchInput } from '../../components/TextInput';
import {
  LEARN_CATEGORIES,
  getCreatorLearnPost,
  learnCategoryLabel,
  learnCoverUrl,
  learnExcerpt,
  listCreatorLearnPosts,
  type CreatorLearnPost,
  type LearnCategory,
} from '../../lib/creatorLearn';
import { notifyError } from '../../lib/errors';
import type { AuthorRecord } from '../../lib/types';
import { requireApprovedAuthor } from './WriterLayout';

export function WriterLearnPage() {
  const { author } = useOutletContext<{ author?: AuthorRecord }>();
  const gate = requireApprovedAuthor(author);
  const { postId } = useParams();
  const [rows, setRows] = useState<CreatorLearnPost[]>([]);
  const [post, setPost] = useState<CreatorLearnPost | null>(null);
  const [loading, setLoading] = useState(true);
  const [missing, setMissing] = useState(false);
  const [category, setCategory] = useState<LearnCategory | 'all'>('all');
  const [query, setQuery] = useState('');

  useEffect(() => {
    if (gate || !author) return;
    let cancelled = false;
    setLoading(true);
    setMissing(false);
    const task = postId
      ? getCreatorLearnPost(postId).then((row) => {
          if (cancelled) return;
          setPost(row);
          setMissing(!row);
        })
      : listCreatorLearnPosts().then((list) => {
          if (!cancelled) setRows(list);
        });
    task.catch(notifyError).finally(() => {
      if (!cancelled) setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [author, gate, postId]);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return rows.filter((row) => {
      if (category !== 'all' && row.category !== category) return false;
      if (!q) return true;
      return `${row.title} ${learnExcerpt(row)} ${learnCategoryLabel(row.category)}`.toLowerCase().includes(q);
    });
  }, [rows, category, query]);

  if (gate) return gate;

  if (postId) {
    return (
      <div className="writer-studio creator-learn-page">
        <Link className="btn btn-ghost btn-sm" to="/writer/learn">
          <IconChevronLeft size={16} />
          <span>บทความทั้งหมด</span>
        </Link>
        {loading ? (
          <PageLoading label="กำลังโหลดบทความ…" />
        ) : missing || !post ? (
          <div className="writer-empty">
            <p>ไม่พบบทความนี้</p>
            <Link to="/writer/learn">กลับศูนย์เรียนรู้</Link>
          </div>
        ) : (
          <CreatorLearnArticle post={post} />
        )}
      </div>
    );
  }

  const featured = visible[0];
  const rest = visible.slice(1);

  return (
    <div className="writer-studio creator-learn-page">
      <header className="writer-page-head">
        <div className="writer-page-head-copy">
          <p className="writer-eyebrow">Stock Comic Creator</p>
          <h1 className="writer-page-title">เรียนรู้</h1>
          <p className="muted">คู่มือและบทความจากทีมงาน สำหรับ Creator ที่ลงผลงานและรับรายได้</p>
        </div>
      </header>

      <div className="creator-learn-tools">
        <SearchInput value={query} onChange={(e) => setQuery(e.target.value)} placeholder="ค้นหาบทความ" aria-label="ค้นหาบทความ" />
        <div className="chips creator-learn-chips" role="tablist" aria-label="หมวดบทความ">
          <button type="button" className={category === 'all' ? 'on' : ''} onClick={() => setCategory('all')}>ทั้งหมด</button>
          {LEARN_CATEGORIES.map((item) => (
            <button
              key={item.value}
              type="button"
              className={category === item.value ? 'on' : ''}
              onClick={() => setCategory(item.value)}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      {loading ? (
        <PageLoading label="กำลังโหลดศูนย์เรียนรู้…" />
      ) : visible.length === 0 ? (
        <div className="writer-empty">
          <p>{rows.length === 0 ? 'ยังไม่มีบทความ' : 'ไม่พบบทความที่ตรงกับคำค้น'}</p>
          <Link to="/writer">กลับแดชบอร์ด</Link>
        </div>
      ) : (
        <>
          {featured ? (
            <Link className="creator-learn-featured" to={`/writer/learn/${featured.id}`}>
              {learnCoverUrl(featured) ? <img src={learnCoverUrl(featured)} alt="" /> : <span className="creator-learn-featured-fallback" />}
              <span>
                <small>{learnCategoryLabel(featured.category)} · {new Date(featured.published_at || featured.created_at).toLocaleDateString('th-TH')}</small>
                <strong>{featured.title}</strong>
                <span>{learnExcerpt(featured)}</span>
              </span>
            </Link>
          ) : null}
          <div className="creator-learn-grid">
            {rest.map((row) => (
              <Link key={row.id} className="creator-learn-card" to={`/writer/learn/${row.id}`}>
                {learnCoverUrl(row) ? <img src={learnCoverUrl(row)} alt="" /> : <span className="creator-learn-card-fallback" />}
                <span>
                  <small>{learnCategoryLabel(row.category)}</small>
                  <strong>{row.title}</strong>
                  <span>{learnExcerpt(row)}</span>
                </span>
                <IconChevronRight size={18} />
              </Link>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
