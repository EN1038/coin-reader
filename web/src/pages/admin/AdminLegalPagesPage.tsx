import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { AdminPageHeader } from '../../components/AdminModal';
import { RichTextEditor } from '../../components/RichTextEditor';
import { TextInput } from '../../components/TextInput';
import { toast } from '../../components/Toast';
import { errMessage } from '../../context/AppContext';
import { LEGAL_PAGE_DEFAULTS, isPlaceholderLegalBody } from '../../lib/legalDefaults';
import { sanitizeRichHtml } from '../../lib/richText';
import { api } from '../../lib/supabase';
import type { LegalPageDoc, LegalPageId } from '../../lib/types';

const TABS: { id: LegalPageId; label: string; path: string }[] = [
  { id: 'tos', label: 'ข้อกำหนดการใช้', path: '/legal/tos' },
  { id: 'privacy', label: 'ความเป็นส่วนตัว', path: '/legal/privacy' },
  { id: 'coins', label: 'นโยบายเหรียญ', path: '/legal/coins' },
];

type FormState = {
  title: string;
  version: string;
  effective_label: string;
  body_html: string;
};

function toForm(doc: LegalPageDoc): FormState {
  return {
    title: doc.title,
    version: doc.version,
    effective_label: doc.effective_label,
    body_html: doc.body_html,
  };
}

export function AdminLegalPagesPage() {
  const [tab, setTab] = useState<LegalPageId>('tos');
  const [rows, setRows] = useState<Partial<Record<LegalPageId, LegalPageDoc>>>({});
  const [form, setForm] = useState<FormState>(() => toForm(LEGAL_PAGE_DEFAULTS.tos));
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);

  async function reload() {
    setLoading(true);
    try {
      const list = await api.adminListLegalPages?.();
      const map: Partial<Record<LegalPageId, LegalPageDoc>> = {};
      for (const row of list ?? []) map[row.id] = row;
      setRows(map);
      const current = map[tab] ?? LEGAL_PAGE_DEFAULTS[tab];
      const resolved = isPlaceholderLegalBody(current.body_html)
        ? { ...LEGAL_PAGE_DEFAULTS[tab], ...current, body_html: LEGAL_PAGE_DEFAULTS[tab].body_html }
        : current;
      setForm(toForm(resolved));
    } catch (e) {
      toast.error(errMessage(e));
      setForm(toForm(LEGAL_PAGE_DEFAULTS[tab]));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void reload();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- initial load only
  }, []);

  useEffect(() => {
    const current = rows[tab] ?? LEGAL_PAGE_DEFAULTS[tab];
    const resolved = isPlaceholderLegalBody(current.body_html)
      ? { ...LEGAL_PAGE_DEFAULTS[tab], ...current, body_html: LEGAL_PAGE_DEFAULTS[tab].body_html }
      : current;
    setForm(toForm(resolved));
  }, [tab, rows]);

  function loadDefaults() {
    const d = LEGAL_PAGE_DEFAULTS[tab];
    setForm(toForm(d));
    toast.info('โหลดค่าเริ่มต้นแล้ว — กดบันทึกเพื่อเผยแพร่');
  }

  async function onSave(e: React.FormEvent) {
    e.preventDefault();
    if (!api.adminUpsertLegalPage) {
      toast.error('API ยังไม่รองรับการแก้หน้านโยบาย');
      return;
    }
    setBusy(true);
    try {
      const saved = await api.adminUpsertLegalPage({
        id: tab,
        title: form.title.trim(),
        version: form.version.trim(),
        effective_label: form.effective_label.trim(),
        body_html: sanitizeRichHtml(form.body_html),
      });
      setRows((prev) => ({ ...prev, [tab]: saved }));
      setForm(toForm(saved));
      toast.ok('บันทึกนโยบายแล้ว');
    } catch (err) {
      toast.error(errMessage(err));
    } finally {
      setBusy(false);
    }
  }

  const meta = TABS.find((t) => t.id === tab)!;
  const updated = rows[tab]?.updated_at;

  return (
    <div className="admin-page">
      <AdminPageHeader
        title="นโยบาย / Legal"
        desc="แก้ไขข้อกำหนด · ความเป็นส่วนตัว · นโยบายเหรียญ ที่แสดงหน้าเว็บสาธารณะ"
        action={
          <Link className="btn btn-ghost" to={meta.path} target="_blank" rel="noreferrer">
            เปิดหน้าสาธารณะ
          </Link>
        }
      />

      <div className="chips" style={{ paddingLeft: 0, paddingRight: 0 }}>
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            className={tab === t.id ? 'on' : undefined}
            onClick={() => setTab(t.id)}
          >
            {t.label}
          </button>
        ))}
      </div>

      {loading ? (
        <p className="muted">กำลังโหลด…</p>
      ) : (
        <form onSubmit={onSave} style={{ maxWidth: 820, display: 'grid', gap: 14 }}>
          <div>
            <div className="muted" style={{ fontSize: 12, marginBottom: 4 }}>หัวข้อ *</div>
            <TextInput
              value={form.title}
              onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
              required
              aria-label="หัวข้อ"
            />
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
            <div style={{ flex: '1 1 160px' }}>
              <div className="muted" style={{ fontSize: 12, marginBottom: 4 }}>เวอร์ชัน</div>
              <TextInput
                value={form.version}
                onChange={(e) => setForm((f) => ({ ...f, version: e.target.value }))}
                placeholder="เช่น tos-v2"
                aria-label="เวอร์ชัน"
              />
            </div>
            <div style={{ flex: '2 1 240px' }}>
              <div className="muted" style={{ fontSize: 12, marginBottom: 4 }}>วันที่มีผล / ป้ายกำกับ</div>
              <TextInput
                value={form.effective_label}
                onChange={(e) => setForm((f) => ({ ...f, effective_label: e.target.value }))}
                placeholder="เช่น 16 พ.ย. 2569 (Asia/Bangkok)"
                aria-label="วันที่มีผล"
              />
            </div>
          </div>

          <div>
            <div className="muted" style={{ fontSize: 12, marginBottom: 8 }}>เนื้อหา</div>
            <RichTextEditor
              value={form.body_html}
              onChange={(html) => setForm((f) => ({ ...f, body_html: html }))}
              placeholder="เขียนเนื้อหานโยบาย…"
              ariaLabel="เนื้อหานโยบาย"
            />
          </div>

          {updated ? (
            <p className="muted" style={{ fontSize: 12, margin: 0 }}>
              อัปเดตล่าสุด: {new Date(updated).toLocaleString('th-TH')}
            </p>
          ) : null}

          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button type="submit" className="btn btn-primary" disabled={busy}>
              {busy ? 'กำลังบันทึก…' : 'บันทึก'}
            </button>
            <button type="button" className="btn btn-ghost" disabled={busy} onClick={loadDefaults}>
              โหลดค่าเริ่มต้น
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
