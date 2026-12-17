import { useEffect, useState, type FormEvent } from 'react';
import { AdminPageHeader } from '../../components/AdminModal';
import { Select } from '../../components/Select';
import { Switch } from '../../components/Switch';
import { toast } from '../../components/Toast';
import { IconChevronDown, IconChevronUp, IconPencil, IconPlus, IconTrash } from '../../components/icons';
import {
  audienceLabel,
  creatorAnnouncementImageUrl,
  deleteCreatorAnnouncement,
  isPopupActive,
  listCreatorAnnouncements,
  removeCreatorAnnouncementImages,
  saveCreatorAnnouncement,
  uploadCreatorAnnouncementImages,
  type AnnouncementAudience,
  type CreatorAnnouncement,
} from '../../lib/creatorAnnouncements';
import { notifyCode, notifyError } from '../../lib/errors';

type Form = {
  id?: string;
  title: string;
  body: string;
  image_paths: string[];
  audience: AnnouncementAudience;
  is_published: boolean;
  /** datetime-local value in the admin's time zone; empty = popup until acknowledged. */
  popup_until: string;
};

const blank = (): Form => ({
  title: '',
  body: '',
  image_paths: [],
  audience: 'creator',
  is_published: false,
  popup_until: '',
});

function toLocalInput(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function fromLocalInput(value: string): string | null {
  if (!value) return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

function popupLabel(row: CreatorAnnouncement): string {
  if (!row.popup_until) return 'popup จนกว่าจะกดรับทราบ';
  const when = new Date(row.popup_until).toLocaleString('th-TH', { dateStyle: 'medium', timeStyle: 'short' });
  return isPopupActive(row) ? `popup ถึง ${when}` : `popup หมดเวลาแล้ว (${when})`;
}

const AUDIENCE_OPTIONS: { value: AnnouncementAudience; label: string }[] = [
  { value: 'creator', label: 'Creator' },
  { value: 'reader', label: 'นักอ่าน' },
  { value: 'both', label: 'ทั้ง Creator และนักอ่าน' },
];

export function AdminCreatorNewsPage() {
  const [rows, setRows] = useState<CreatorAnnouncement[]>([]);
  const [form, setForm] = useState<Form>(blank);
  const [files, setFiles] = useState<File[]>([]);
  const [previews, setPreviews] = useState<string[]>([]);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);

  async function reload() {
    try {
      setRows(await listCreatorAnnouncements({ admin: true }));
    } catch (error) {
      notifyError(error);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void reload();
  }, []);

  useEffect(() => {
    const urls = files.map((f) => URL.createObjectURL(f));
    setPreviews(urls);
    return () => urls.forEach((url) => URL.revokeObjectURL(url));
  }, [files]);

  useEffect(() => {
    if (!editing) return;
    const el = document.querySelector('.creator-news-editor');
    el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [editing]);

  function openNew() {
    setForm(blank());
    setFiles([]);
    setEditing(true);
  }

  function openEdit(row: CreatorAnnouncement) {
    setForm({
      id: row.id,
      title: row.title,
      body: row.body,
      image_paths: [...row.image_paths],
      audience: row.audience,
      is_published: row.is_published,
      popup_until: toLocalInput(row.popup_until),
    });
    setFiles([]);
    setEditing(true);
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!form.title.trim() || !form.body.trim()) {
      notifyCode('VAL-002');
      return;
    }
    setBusy(true);
    let newPaths: string[] = [];
    let saved = false;
    try {
      newPaths = await uploadCreatorAnnouncementImages(files);
      await saveCreatorAnnouncement({
        ...form,
        image_paths: [...form.image_paths, ...newPaths],
        popup_until: fromLocalInput(form.popup_until),
      });
      saved = true;
      const previous = rows.find((r) => r.id === form.id)?.image_paths || [];
      const removed = previous.filter((path) => !form.image_paths.includes(path));
      if (removed.length) void removeCreatorAnnouncementImages(removed).catch(notifyError);
      setEditing(false);
      setFiles([]);
      await reload();
      toast.ok(form.is_published ? 'เผยแพร่ประกาศแล้ว' : 'บันทึกฉบับร่างแล้ว');
    } catch (error) {
      if (!saved && newPaths.length) void removeCreatorAnnouncementImages(newPaths).catch(notifyError);
      notifyError(error);
    } finally {
      setBusy(false);
    }
  }

  async function remove(id: string) {
    if (!window.confirm('ลบประกาศนี้?')) return;
    setBusy(true);
    try {
      const imagePaths = rows.find((r) => r.id === id)?.image_paths || [];
      await deleteCreatorAnnouncement(id);
      if (imagePaths.length) void removeCreatorAnnouncementImages(imagePaths).catch(notifyError);
      await reload();
      toast.ok('ลบประกาศแล้ว');
    } catch (error) {
      notifyError(error);
    } finally {
      setBusy(false);
    }
  }

  function moveImage(index: number, delta: number) {
    const next = [...form.image_paths];
    const target = index + delta;
    if (target < 0 || target >= next.length) return;
    [next[index], next[target]] = [next[target], next[index]];
    setForm((f) => ({ ...f, image_paths: next }));
  }

  const publishHint =
    form.audience === 'reader'
      ? 'เผยแพร่ให้นักอ่านเห็น (popup หน้าเว็บ)'
      : form.audience === 'both'
        ? 'เผยแพร่ให้ทั้ง Creator และนักอ่าน'
        : 'เผยแพร่ให้ Creator เห็น';

  return (
    <div className="admin-page creator-news-admin">
      <AdminPageHeader
        title="ข่าวสาร"
        desc="สร้างประกาศแบบ popup — เลือกส่งให้นักอ่าน Creator หรือทั้งสองกลุ่ม"
        action={
          <button type="button" className="btn btn-primary" onClick={openNew}>
            <IconPlus size={18} />
            <span>สร้างประกาศ</span>
          </button>
        }
      />

      {editing && (
        <form
          className="card creator-news-editor"
          onSubmit={(e) => {
            void save(e);
          }}
        >
          <div className="row-between">
            <h2>{form.id ? 'แก้ไขประกาศ' : 'ประกาศใหม่'}</h2>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEditing(false)}>
              ปิด
            </button>
          </div>
          <label>
            หัวข้อ
            <input
              className="input"
              value={form.title}
              maxLength={160}
              required
              onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
            />
          </label>
          <label>
            เนื้อหา
            <textarea
              className="input"
              rows={8}
              value={form.body}
              maxLength={20000}
              required
              onChange={(e) => setForm((f) => ({ ...f, body: e.target.value }))}
            />
          </label>
          <div className="field">
            <span className="creator-news-field-label">ส่งให้ใคร</span>
            <Select
              value={form.audience}
              options={AUDIENCE_OPTIONS}
              onChange={(audience) => setForm((f) => ({ ...f, audience }))}
              aria-label="กลุ่มผู้รับประกาศ"
            />
          </div>
          <div className="field creator-news-popup-until">
            <label htmlFor="news-popup-until" className="creator-news-field-label">แสดงเป็น popup ถึงวันเวลา</label>
            <div className="creator-news-popup-until-row">
              <input
                id="news-popup-until"
                className="input"
                type="datetime-local"
                value={form.popup_until}
                min={form.id ? undefined : toLocalInput(new Date().toISOString())}
                onChange={(e) => setForm((f) => ({ ...f, popup_until: e.target.value }))}
              />
              {form.popup_until && (
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => setForm((f) => ({ ...f, popup_until: '' }))}>
                  ไม่จำกัด
                </button>
              )}
            </div>
            <small className="muted">
              เว้นว่าง = popup จนกว่าผู้ใช้แต่ละคนจะกดรับทราบ · พ้นเวลานี้แล้ว popup จะไม่ขึ้น แต่ประกาศยังอยู่ในหน้ารวมประกาศ
            </small>
          </div>
          <label className="creator-news-upload">
            เพิ่มรูปภาพ (JPEG, PNG, WebP · ไม่เกิน 5 MB ต่อรูป)
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp"
              multiple
              onChange={(e) => {
                const chosen = Array.from(e.target.files || []);
                if (chosen.some((file) => !['image/jpeg', 'image/png', 'image/webp'].includes(file.type))) {
                  notifyCode('UPL-002');
                } else if (chosen.some((file) => file.size > 5 * 1024 * 1024)) {
                  notifyCode('UPL-001');
                } else {
                  setFiles((prev) => [...prev, ...chosen]);
                }
                e.target.value = '';
              }}
            />
          </label>
          {(form.image_paths.length > 0 || files.length > 0) && (
            <div className="creator-news-edit-images">
              {form.image_paths.map((path, index) => (
                <div key={`${path}-${index}`} className="creator-news-edit-image">
                  <img src={creatorAnnouncementImageUrl(path)} alt={`รูปที่ ${index + 1}`} />
                  <div>
                    <button type="button" onClick={() => moveImage(index, -1)} aria-label="เลื่อนรูปขึ้น">
                      <IconChevronUp size={16} />
                    </button>
                    <button type="button" onClick={() => moveImage(index, 1)} aria-label="เลื่อนรูปลง">
                      <IconChevronDown size={16} />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setForm((f) => ({
                          ...f,
                          image_paths: f.image_paths.filter((_, i) => i !== index),
                        }))
                      }
                      aria-label="ลบรูป"
                    >
                      <IconTrash size={16} />
                    </button>
                  </div>
                </div>
              ))}
              {files.map((file, index) => (
                <div key={`${file.name}-${index}`} className="creator-news-edit-image">
                  <img src={previews[index]} alt={`รูปใหม่ ${index + 1}`} />
                  <button type="button" onClick={() => setFiles((prev) => prev.filter((_, i) => i !== index))}>
                    ลบ
                  </button>
                </div>
              ))}
            </div>
          )}
          <div className="creator-news-publish">
            <Switch
              checked={form.is_published}
              onChange={(is_published) => setForm((f) => ({ ...f, is_published }))}
              aria-label={publishHint}
            />
            <span>{publishHint}</span>
          </div>
          <div className="creator-news-actions">
            <button type="button" className="btn btn-ghost" onClick={() => setEditing(false)}>
              ยกเลิก
            </button>
            <button type="submit" className="btn btn-primary" disabled={busy}>
              {busy ? 'กำลังบันทึก…' : 'บันทึกประกาศ'}
            </button>
          </div>
        </form>
      )}

      {loading ? (
        <div className="card pad">กำลังโหลดประกาศ…</div>
      ) : rows.length === 0 ? (
        <div className="card pad muted">ยังไม่มีประกาศ</div>
      ) : (
        <div className="creator-news-admin-list">
          {rows.map((row) => (
            <article key={row.id} className="card creator-news-admin-row">
              <button
                type="button"
                className="creator-news-admin-hit"
                onClick={() => openEdit(row)}
                aria-label={`แก้ไขประกาศ ${row.title}`}
              >
                {row.image_paths[0] && (
                  <img src={creatorAnnouncementImageUrl(row.image_paths[0])} alt="" />
                )}
                <div className="creator-news-admin-copy">
                  <span className={row.is_published ? 'creator-news-status on' : 'creator-news-status'}>
                    {row.is_published ? 'เผยแพร่แล้ว' : 'ฉบับร่าง'} · {audienceLabel(row.audience)} · {popupLabel(row)}
                  </span>
                  <h2>{row.title}</h2>
                  <p>{row.body}</p>
                  <small>
                    {new Date(row.published_at || row.created_at).toLocaleString('th-TH')} · {row.image_paths.length} รูป
                    {' · '}
                    แตะเพื่อดู/แก้ไขข้อความเต็ม
                  </small>
                </div>
              </button>
              <div className="creator-news-row-actions">
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => openEdit(row)}>
                  <IconPencil size={16} />
                  <span>แก้ไข</span>
                </button>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  disabled={busy}
                  onClick={() => {
                    void remove(row.id);
                  }}
                >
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
