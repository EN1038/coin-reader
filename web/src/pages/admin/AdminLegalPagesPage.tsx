import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { AdminPageHeader } from '../../components/AdminModal';
import { RichTextEditor } from '../../components/RichTextEditor';
import { TextInput } from '../../components/TextInput';
import { toast } from '../../components/Toast';

import {
  COPYRIGHT_CONTACT_PLACEHOLDER,
  copyrightContactIsPlaceholder,
  type CopyrightContact,
} from '../../lib/copyrightContact';
import { LEGAL_PAGE_DEFAULTS, isPlaceholderLegalBody } from '../../lib/legalDefaults';
import { uploadLegalImage } from '../../lib/legalAssets';
import { sanitizeRichHtml } from '../../lib/richText';
import { api } from '../../lib/supabase';
import type { LegalPageDoc, LegalPageId } from '../../lib/types';
import { notifyError, notifyCode } from '../../lib/errors';

const TABS: { id: LegalPageId; label: string; path: string }[] = [
  { id: 'tos', label: 'ข้อกำหนดการใช้', path: '/legal/tos' },
  { id: 'privacy', label: 'ความเป็นส่วนตัว', path: '/legal/privacy' },
  { id: 'coins', label: 'นโยบายเหรียญ', path: '/legal/coins' },
  { id: 'writer', label: 'ข้อกำหนด Creator', path: '/writer/terms' },
  { id: 'guide', label: 'คู่มือการใช้งาน', path: '/guide' },
];

function parseLegalTab(raw: string | null): LegalPageId {
  if (raw === 'privacy' || raw === 'coins' || raw === 'writer' || raw === 'tos' || raw === 'guide') return raw;
  return 'tos';
}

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
  const [searchParams, setSearchParams] = useSearchParams();
  const tab = parseLegalTab(searchParams.get('tab'));
  const [rows, setRows] = useState<Partial<Record<LegalPageId, LegalPageDoc>>>({});
  const [form, setForm] = useState<FormState>(() => toForm(LEGAL_PAGE_DEFAULTS[tab]));
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [contact, setContact] = useState<CopyrightContact>(COPYRIGHT_CONTACT_PLACEHOLDER);
  const [contactBusy, setContactBusy] = useState(false);

  function setTab(id: LegalPageId) {
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (id === 'tos') next.delete('tab');
        else next.set('tab', id);
        return next;
      },
      { replace: true },
    );
  }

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
      notifyError(e);
      setForm(toForm(LEGAL_PAGE_DEFAULTS[tab]));
    } finally {
      setLoading(false);
    }
    try {
      const row = await api.getCopyrightContact?.();
      if (row) setContact(row);
    } catch {
      setContact(COPYRIGHT_CONTACT_PLACEHOLDER);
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
      notifyCode('SYS-015');
      return;
    }
    setBusy(true);
    try {
      const saved = await api.adminUpsertLegalPage({
        id: tab,
        title: form.title.trim(),
        version: form.version.trim(),
        effective_label: form.effective_label.trim(),
        body_html: sanitizeRichHtml(form.body_html, { allowImages: tab === 'guide' }),
      });
      setRows((prev) => ({ ...prev, [tab]: saved }));
      setForm(toForm(saved));
      toast.ok('บันทึกนโยบายแล้ว');
    } catch (err) {
      notifyError(err);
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
        desc="แก้ไขข้อกำหนด · ความเป็นส่วนตัว · นโยบายเหรียญ · ข้อกำหนด Creator · คู่มือการใช้งาน · ผู้รับแจ้งละเมิดลิขสิทธิ์"
        action={
          <Link className="btn btn-ghost" to={meta.path} target="_blank" rel="noreferrer">
            เปิดหน้าสาธารณะ
          </Link>
        }
      />

      <form
        className="card"
        style={{ padding: 16, marginBottom: 16, display: 'grid', gap: 10, maxWidth: 820 }}
        onSubmit={(e) => {
          e.preventDefault();
          if (!api.adminUpsertCopyrightContact) {
            notifyCode('SYS-015');
            return;
          }
          setContactBusy(true);
          void api.adminUpsertCopyrightContact(contact)
            .then((saved) => {
              setContact(saved);
              toast.ok('บันทึกผู้รับแจ้งละเมิดแล้ว');
            })
            .catch((err) => notifyError(err))
            .finally(() => setContactBusy(false));
        }}
      >
        <h2 style={{ fontSize: 16, margin: 0 }}>ผู้รับแจ้งละเมิดลิขสิทธิ์ (มาตรา 43/4(3))</h2>
        <p className="muted" style={{ fontSize: 13, margin: 0 }}>
          กรอกข้อมูลจริงทั้ง 4 ช่องก่อนเปิด Production ค่าที่ขึ้นต้นด้วย [กรอกก่อนเปิดตัว] เป็นตัวอย่างเท่านั้น
          แสดงที่ /legal/takedown และอ้างอิงในข้อกำหนดการใช้
        </p>
        {copyrightContactIsPlaceholder(contact) && (
          <p style={{ margin: 0, fontSize: 13, color: 'var(--danger)' }}>
            ยังเป็นค่าตัวอย่าง — Kamalat ต้องแก้ก่อนเปิดให้บริการจริง
          </p>
        )}
        <label className="field">
          <span>ชื่อผู้ให้บริการ / ผู้รับมอบหมาย</span>
          <TextInput value={contact.agent_name} onChange={(e) => setContact((c) => ({ ...c, agent_name: e.target.value }))} required />
        </label>
        <label className="field">
          <span>ที่อยู่</span>
          <TextInput value={contact.address} onChange={(e) => setContact((c) => ({ ...c, address: e.target.value }))} required />
        </label>
        <label className="field">
          <span>หมายเลขโทรศัพท์</span>
          <TextInput value={contact.phone} onChange={(e) => setContact((c) => ({ ...c, phone: e.target.value }))} required />
        </label>
        <label className="field">
          <span>อีเมลรับแจ้งละเมิดลิขสิทธิ์</span>
          <TextInput type="email" value={contact.email} onChange={(e) => setContact((c) => ({ ...c, email: e.target.value }))} required />
        </label>
        <button type="submit" className="btn btn-primary" disabled={contactBusy} style={{ justifySelf: 'start' }}>
          {contactBusy ? 'กำลังบันทึก…' : 'บันทึกผู้รับแจ้ง'}
        </button>
      </form>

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
              placeholder={tab === 'guide' ? 'เขียนเนื้อหาคู่มือ…' : 'เขียนเนื้อหานโยบาย…'}
              ariaLabel={tab === 'guide' ? 'เนื้อหาคู่มือ' : 'เนื้อหานโยบาย'}
              allowImages={tab === 'guide'}
              uploadImage={tab === 'guide' ? uploadLegalImage : undefined}
            />
            {tab === 'guide' ? (
              <p className="muted" style={{ fontSize: 12, margin: '6px 0 0' }}>
                ใส่รูปประกอบ: กดปุ่ม "อัปโหลดรูปภาพ" (ไอคอนรูปภาพ) ในแถบเครื่องมือ เลือกไฟล์ PNG / JPEG / WebP จากเครื่อง แล้วใส่คำอธิบายรูป
              </p>
            ) : null}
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
