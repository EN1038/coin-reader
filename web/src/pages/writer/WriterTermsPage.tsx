import { Link, useOutletContext } from 'react-router-dom';
import { IconScales } from '../../components/icons';
import { PRODUCT_NAME } from '../../lib/brand';
import {
  WRITER_POLICY_SECTIONS,
  WRITER_POLICY_VERSION,
} from '../../lib/writerPolicy';
import type { AuthorRecord } from '../../lib/types';
import { requireApprovedAuthor } from './WriterLayout';

export function WriterTermsPage() {
  const { author } = useOutletContext<{ author?: AuthorRecord }>();
  const gate = requireApprovedAuthor(author);
  if (gate) return gate;

  return (
    <div className="writer-studio creator-terms">
      <section className="creator-terms-hero" aria-label="ข้อกำหนดการใช้งาน">
        <div className="creator-terms-hero-ic" aria-hidden>
          <IconScales size={36} />
        </div>
        <div>
          <h1 className="writer-page-title">ข้อกำหนดการใช้งาน</h1>
          <p className="muted" style={{ margin: '6px 0 0', fontSize: 14, lineHeight: 1.5 }}>
            กรุณาอ่านและทำความเข้าใจก่อนใช้งานโซน Creator {PRODUCT_NAME}
          </p>
        </div>
      </section>

      <article className="creator-terms-doc">
        <div className="creator-terms-meta">
          <span className="creator-terms-tag">ข้อกำหนด</span>
          <span className="muted">เวอร์ชัน {WRITER_POLICY_VERSION}</span>
          <Link to="/legal/tos" className="writer-text-link">ข้อกำหนดแพลตฟอร์ม</Link>
        </div>

        {WRITER_POLICY_SECTIONS.map((sec, i) => (
          <div key={i} className="creator-terms-block">
            {sec.title ? <h2>{sec.title}</h2> : null}
            {sec.body ? <p className="creator-terms-body">{sec.body}</p> : null}
            {sec.items?.map((item) => (
              <div key={item.title} className="creator-terms-item">
                <h3>{item.title}</h3>
                <p>{item.body}</p>
              </div>
            ))}
          </div>
        ))}
      </article>
    </div>
  );
}
