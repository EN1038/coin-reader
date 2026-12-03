import { useEffect, useState } from 'react';
import { Link, useOutletContext } from 'react-router-dom';
import { IconPencil, IconScales } from '../../components/icons';
import { PRODUCT_NAME } from '../../lib/brand';
import { LEGAL_PAGE_DEFAULTS, isPlaceholderLegalBody } from '../../lib/legalDefaults';
import { sanitizeRichHtml } from '../../lib/richText';
import { api } from '../../lib/supabase';
import type { AuthorRecord, LegalPageDoc } from '../../lib/types';
import { requireApprovedAuthor } from './WriterLayout';

function resolveWriterDoc(row: LegalPageDoc | null | undefined): LegalPageDoc {
  const fallback = LEGAL_PAGE_DEFAULTS.writer;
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

export function WriterTermsPage() {
  const { author } = useOutletContext<{ author?: AuthorRecord }>();
  const gate = requireApprovedAuthor(author);
  const [doc, setDoc] = useState<LegalPageDoc>(() => LEGAL_PAGE_DEFAULTS.writer);
  const [loading, setLoading] = useState(true);
  const [canEdit, setCanEdit] = useState(false);

  useEffect(() => {
    if (gate) return;
    let cancelled = false;
    setLoading(true);
    void (async () => {
      try {
        const row = await api.getLegalPage?.('writer');
        if (!cancelled) setDoc(resolveWriterDoc(row ?? null));
      } catch {
        if (!cancelled) setDoc(LEGAL_PAGE_DEFAULTS.writer);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [gate]);

  useEffect(() => {
    if (gate) return;
    let cancelled = false;
    void api
      .isAdmin()
      .then((ok) => {
        if (!cancelled) setCanEdit(ok);
      })
      .catch(() => {
        if (!cancelled) setCanEdit(false);
      });
    return () => {
      cancelled = true;
    };
  }, [gate]);

  if (gate) return gate;

  return (
    <div className="writer-studio creator-terms">
      <section className="creator-terms-hero" aria-label="ข้อกำหนดการใช้งาน">
        <div className="creator-terms-hero-ic" aria-hidden>
          <IconScales size={36} />
        </div>
        <div className="creator-terms-hero-copy">
          <div className="creator-terms-hero-row">
            <h1 className="writer-page-title">{doc.title || 'ข้อกำหนดการใช้งาน'}</h1>
            {canEdit ? (
              <Link
                to="/admin/legal?tab=writer"
                className="btn btn-ghost btn-sm"
                aria-label="แก้ไขข้อกำหนด Creator"
              >
                <IconPencil size={16} />
                <span>แก้ไข</span>
              </Link>
            ) : null}
          </div>
          <p className="muted" style={{ margin: '6px 0 0', fontSize: 14, lineHeight: 1.5 }}>
            กรุณาอ่านและทำความเข้าใจก่อนใช้งานโซน Creator {PRODUCT_NAME}
            {loading ? ' · กำลังโหลด…' : ''}
          </p>
        </div>
      </section>

      <article className="creator-terms-doc">
        <div className="creator-terms-meta">
          <span className="creator-terms-tag">ข้อกำหนด</span>
          {doc.version ? <span className="muted">เวอร์ชัน {doc.version}</span> : null}
          <Link to="/legal/tos" className="writer-text-link">ข้อกำหนดแพลตฟอร์ม</Link>
        </div>

        <div
          className="creator-terms-html"
          dangerouslySetInnerHTML={{ __html: sanitizeRichHtml(doc.body_html) }}
        />
      </article>
    </div>
  );
}
