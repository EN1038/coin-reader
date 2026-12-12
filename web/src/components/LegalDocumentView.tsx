import { useEffect, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Topbar } from './Topbar';
import { LEGAL_ENTITY_NAME, PRODUCT_NAME } from '../lib/brand';
import { LEGAL_PAGE_DEFAULTS, isPlaceholderLegalBody } from '../lib/legalDefaults';
import { sanitizeRichHtml } from '../lib/richText';
import { api } from '../lib/supabase';
import type { LegalPageDoc, LegalPageId } from '../lib/types';

function resolveDoc(id: LegalPageId, row: LegalPageDoc | null | undefined): LegalPageDoc {
  const fallback = LEGAL_PAGE_DEFAULTS[id];
  if (!row) return fallback;
  if (isPlaceholderLegalBody(row.body_html)) {
    return {
      ...fallback,
      title: row.title || fallback.title,
      version: row.version || fallback.version,
      effective_label: row.effective_label || fallback.effective_label,
      updated_at: row.updated_at,
    };
  }
  return row;
}

const FOOTER: Record<LegalPageId, ReactNode> = {
  tos: (
    <p style={{ marginTop: 20 }}>
      รายละเอียดเหรียญเพิ่มเติม: <Link to="/legal/coins">นโยบายเหรียญ</Link>
      {' · '}
      ศูนย์ช่วยเหลือ: <Link to="/help">/help</Link>
    </p>
  ),
  privacy: (
    <p style={{ marginTop: 20 }}>
      ศูนย์ช่วยเหลือ: <Link to="/help">/help</Link>
      {' · '}
      ตั้งค่าบัญชี: <Link to="/me/settings">/me/settings</Link>
      {' · '}
      แจ้งละเมิด: <Link to="/legal/takedown">/legal/takedown</Link>
    </p>
  ),
  coins: (
    <p style={{ marginTop: 20 }}>
      แจ้งละเมิด: <Link to="/legal/takedown">/legal/takedown</Link>
      {' · '}
      ศูนย์ช่วยเหลือ: <Link to="/help">/help</Link>
    </p>
  ),
  writer: (
    <p style={{ marginTop: 20 }}>
      ข้อกำหนดแพลตฟอร์ม: <Link to="/legal/tos">/legal/tos</Link>
      {' · '}
      ศูนย์ช่วยเหลือ: <Link to="/help">/help</Link>
    </p>
  ),
  guide: (
    <p style={{ marginTop: 20 }}>
      มีปัญหาการใช้งาน: <Link to="/help">ศูนย์ช่วยเหลือ</Link>
      {' · '}
      <Link to="/help/report">รายงานปัญหา</Link>
    </p>
  ),
};

export function LegalDocumentView({ id }: { id: LegalPageId }) {
  const [doc, setDoc] = useState<LegalPageDoc>(() => LEGAL_PAGE_DEFAULTS[id]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    (async () => {
      try {
        const row = await api.getLegalPage?.(id);
        if (!cancelled) setDoc(resolveDoc(id, row ?? null));
      } catch {
        if (!cancelled) setDoc(LEGAL_PAGE_DEFAULTS[id]);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [id]);

  return (
    <>
      <Topbar title={doc.title} back showCoin={false} />
      <div className="legal">
        <h1>{doc.title}</h1>
        {id === 'guide' ? (
          loading ? <p className="ex" style={{ marginBottom: 12 }}>กำลังโหลด…</p> : null
        ) : (
          <p className="ex" style={{ marginBottom: 12 }}>
            {PRODUCT_NAME} · {LEGAL_ENTITY_NAME}
            {doc.effective_label ? ` · ${doc.effective_label}` : ''}
            {doc.version ? ` · ${doc.version}` : ''}
            {loading ? ' · กำลังโหลด…' : ''}
          </p>
        )}
        <div
          className="legal-body"
          dangerouslySetInnerHTML={{ __html: sanitizeRichHtml(doc.body_html, { allowImages: id === 'guide' }) }}
        />
        {FOOTER[id]}
      </div>
    </>
  );
}

