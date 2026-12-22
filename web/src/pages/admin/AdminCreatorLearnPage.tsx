import { useEffect, useState, type FormEvent } from 'react';
import { AdminPageHeader } from '../../components/AdminModal';
import { CreatorLearnArticle } from '../../components/CreatorLearnArticle';
import { RichTextEditor } from '../../components/RichTextEditor';
import { Select } from '../../components/Select';
import { Switch } from '../../components/Switch';
import { TextArea, TextInput } from '../../components/TextInput';
import { toast } from '../../components/Toast';
import { IconPencil, IconPlus, IconTrash } from '../../components/icons';
import {
  LEARN_CATEGORIES,
  collectLearnImageUrls,
  deleteCreatorLearnPost,
  learnCategoryLabel,
  learnCoverUrl,
  listCreatorLearnPosts,
  removeCreatorLearnImages,
  saveCreatorLearnPost,
  uploadCreatorLearnImage,
  type CreatorLearnPost,
  type LearnCategory,
} from '../../lib/creatorLearn';
import { firstRichImageSrc, richHtmlToPlainPreview, sanitizeRichHtml } from '../../lib/richText';
import { notifyCode, notifyError } from '../../lib/errors';

type Form = {
  id?: string;
  title: string;
  excerpt: string;
  category: LearnCategory;
  cover_url: string;
  body_html: string;
  is_published: boolean;
};

const blank = (): Form => ({
  title: '',
  excerpt: '',
  category: 'start',
  cover_url: '',
  body_html: '',
  is_published: false,
});

export function AdminCreatorLearnPage() {
  const [rows, setRows] = useState<CreatorLearnPost[]>([]);
  const [form, setForm] = useState<Form>(blank);
  const [editing, setEditing] = useState(false);
  const [preview, setPreview] = useState(false);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);

  async function reload() {
    try {
      setRows(await listCreatorLearnPosts({ admin: true }));
    } catch (error) {
      notifyError(error);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void reload();
  }, []);

  function openNew() {
    setForm(blank());
    setPreview(false);
    setEditing(true);
  }

  function openEdit(row: CreatorLearnPost) {
    setForm({
      id: row.id,
      title: row.title,
      excerpt: row.excerpt,
      category: row.category,
      cover_url: row.cover_url,
      body_html: row.body_html,
      is_published: row.is_published,
    });
    setPreview(false);
    setEditing(true);
  }

  async function onCover(file: File | undefined) {
    if (!file) return;
    setBusy(true);
    try {
      const url = await uploadCreatorLearnImage(file);
      setForm((current) => ({ ...current, cover_url: url }));
    } catch (error) {
      notifyError(error);
    } finally {
      setBusy(false);
    }
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    const body = sanitizeRichHtml(form.body_html, { allowImages: true, learnLayout: true });
    if (!form.title.trim() || (!richHtmlToPlainPreview(body) && !firstRichImageSrc(body))) {
      notifyCode('VAL-002');
      return;
    }
    setBusy(true);
    try {
      const previous = rows.find((row) => row.id === form.id);
      await saveCreatorLearnPost({ ...form, body_html: body });
      if (previous) {
        const kept = new Set(collectLearnImageUrls({ cover_url: form.cover_url, body_html: body }));
        const removed = collectLearnImageUrls(previous).filter((url) => !kept.has(url));
        if (removed.length) void removeCreatorLearnImages(removed).catch(notifyError);
      }
      setEditing(false);
      await reload();
      toast.ok(form.is_published ? 'เผยแพร่บทความแล้ว' : 'บันทึกฉบับร่างแล้ว');
    } catch (error) {
      notifyError(error);
    } finally {
      setBusy(false);
    }
  }

  async function remove(row: CreatorLearnPost) {
    if (!window.confirm('ลบบทความนี้?')) return;
    setBusy(true);
    try {
      await deleteCreatorLearnPost(row.id);
      void removeCreatorLearnImages(collectLearnImageUrls(row)).catch(notifyError);
      await reload();
      toast.ok('ลบบทความแล้ว');
    } catch (error) {
      notifyError(error);
    } finally {
      setBusy(false);
    }
  }

  const previewStamp = rows.find((row) => row.id === form.id)?.updated_at || '2026-12-21T00:00:00.000Z';
  const previewPost: CreatorLearnPost = {
    id: form.id || 'preview',
    title: form.title || 'ยังไม่มีหัวข้อ',
    excerpt: form.excerpt,
    category: form.category,
    cover_url: form.cover_url,
    body_html: form.body_html,
    is_published: form.is_published,
    published_at: previewStamp,
    created_at: previewStamp,
    updated_at: previewStamp,
  };

  return (
    <div className="admin-page creator-learn-admin">
      <AdminPageHeader
        title="ศูนย์เรียนรู้"
        desc="เขียนบทความให้ Creator อ่านในหน้าเรียนรู้ มีเฉพาะแอดมินที่ลงบทความได้"
        action={
          <button type="button" className="btn btn-primary" onClick={openNew}>
            <IconPlus size={18} />
            <span>เขียนบทความ</span>
          </button>
        }
      />

      {editing && (
        <form className="card creator-news-editor" onSubmit={(event) => { void save(event); }}>
          <div className="row-between">
            <h2>{form.id ? 'แก้ไขบทความ' : 'บทความใหม่'}</h2>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEditing(false)}>ปิด</button>
          </div>
          <div className="field">
            <span className="creator-news-field-label">หัวข้อ</span>
            <TextInput
              value={form.title}
              maxLength={160}
              required
              onChange={(e) => setForm((current) => ({ ...current, title: e.target.value }))}
              aria-label="หัวข้อบทความ"
            />
          </div>
          <div className="field">
            <span className="creator-news-field-label">คำโปรย</span>
            <TextArea
              value={form.excerpt}
              maxLength={280}
              rows={3}
              onChange={(e) => setForm((current) => ({ ...current, excerpt: e.target.value }))}
              aria-label="คำโปรย"
            />
          </div>
          <div className="field">
            <span className="creator-news-field-label">หมวด</span>
            <Select
              value={form.category}
              options={[...LEARN_CATEGORIES]}
              onChange={(category) => setForm((current) => ({ ...current, category }))}
              aria-label="หมวดบทความ"
            />
          </div>
          <div className="creator-learn-cover-field">
            <span className="creator-news-field-label">รูปปก</span>
            {form.cover_url ? <img src={form.cover_url} alt="" /> : null}
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp"
              onChange={(e) => {
                void onCover(e.target.files?.[0]);
                e.target.value = '';
              }}
            />
            {form.cover_url ? (
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setForm((current) => ({ ...current, cover_url: '' }))}>
                เอารูปปกออก
              </button>
            ) : (
              <small className="muted">ถ้าไม่ใส่ ระบบจะใช้รูปแรกในบทความเป็นปก</small>
            )}
          </div>
          <div>
            <div className="muted" style={{ fontSize: 12, marginBottom: 8 }}>เนื้อหา</div>
            <RichTextEditor
              value={form.body_html}
              onChange={(body_html) => setForm((current) => ({ ...current, body_html }))}
              placeholder="เขียนบทความ…"
              ariaLabel="เนื้อหาบทความ"
              allowImages
              articleTools
              uploadImage={uploadCreatorLearnImage}
            />
            <p className="muted" style={{ fontSize: 12, margin: '6px 0 0' }}>
              แทรกรูปได้หลายแบบ: รูปเดี่ยวแล้วคลิกรูปเพื่อจัดเต็มความกว้าง ชิดซ้าย หรือชิดขวา จากนั้นพิมพ์ข้อความต่อจากรูป และปุ่มรูปคู่สำหรับวางสองภาพข้างกัน
            </p>
          </div>
          <div className="creator-news-publish">
            <Switch
              checked={form.is_published}
              onChange={(is_published) => setForm((current) => ({ ...current, is_published }))}
              aria-label="เผยแพร่ให้ Creator เห็น"
            />
            <span>เผยแพร่ให้ Creator เห็นในหน้าเรียนรู้</span>
          </div>
          <div className="creator-news-actions">
            <button type="button" className="btn btn-ghost" onClick={() => setPreview((value) => !value)}>
              {preview ? 'กลับไปแก้' : 'ดูตัวอย่าง'}
            </button>
            <button type="button" className="btn btn-ghost" onClick={() => setEditing(false)}>ยกเลิก</button>
            <button type="submit" className="btn btn-primary" disabled={busy}>
              {busy ? 'กำลังบันทึก…' : 'บันทึกบทความ'}
            </button>
          </div>
          {preview ? <CreatorLearnArticle post={previewPost} /> : null}
        </form>
      )}

      {loading ? (
        <div className="card pad">กำลังโหลดบทความ…</div>
      ) : rows.length === 0 ? (
        <div className="card pad muted">ยังไม่มีบทความ</div>
      ) : (
        <div className="creator-news-admin-list">
          {rows.map((row) => (
            <article key={row.id} className="card creator-news-admin-row">
              <button type="button" className="creator-news-admin-hit creator-learn-admin-hit" onClick={() => openEdit(row)} aria-label={`แก้ไขบทความ ${row.title}`}>
                {learnCoverUrl(row) ? <img src={learnCoverUrl(row)} alt="" /> : null}
                <div className="creator-news-admin-copy">
                  <span className={row.is_published ? 'creator-news-status on' : 'creator-news-status'}>
                    {row.is_published ? 'เผยแพร่แล้ว' : 'ฉบับร่าง'} · {learnCategoryLabel(row.category)}
                  </span>
                  <h2>{row.title}</h2>
                  <p>{row.excerpt || richHtmlToPlainPreview(row.body_html)}</p>
                  <small>{new Date(row.published_at || row.created_at).toLocaleString('th-TH')}</small>
                </div>
              </button>
              <div className="creator-news-row-actions">
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => openEdit(row)}>
                  <IconPencil size={16} />
                  <span>แก้ไข</span>
                </button>
                <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => { void remove(row); }}>
                  <IconTrash size={16} />
                  <span>ลบ</span>
                </button>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
