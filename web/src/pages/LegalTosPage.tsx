import { Link } from 'react-router-dom';
import { Topbar } from '../components/Topbar';
import { PRODUCT_NAME } from '../lib/brand';
import {
  LEGAL_TOS_EFFECTIVE,
  LEGAL_TOS_SECTIONS,
  LEGAL_TOS_VERSION,
} from '../lib/legalTos';

export function LegalTosPage() {
  return (
    <>
      <Topbar title="ข้อกำหนดการใช้" back showCoin={false} />
      <div className="legal">
        <p className="ex" style={{ marginBottom: 12 }}>
          ข้อตกลงและเงื่อนไขการใช้บริการ (Terms of Service) · {PRODUCT_NAME}
          {' · '}
          {LEGAL_TOS_EFFECTIVE}
          {' · '}
          {LEGAL_TOS_VERSION}
        </p>

        {LEGAL_TOS_SECTIONS.map((sec) => (
          <section key={sec.title}>
            <h2>{sec.title}</h2>
            {sec.blocks.map((block, i) => (
              block.kind === 'p' ? (
                <p key={i}>{block.text}</p>
              ) : (
                <ul key={i}>
                  {block.items.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              )
            ))}
          </section>
        ))}

        <p style={{ marginTop: 20 }}>
          รายละเอียดเหรียญเพิ่มเติม: <Link to="/legal/coins">นโยบายเหรียญ</Link>
          {' · '}
          ศูนย์ช่วยเหลือ: <Link to="/help">/help</Link>
        </p>
      </div>
    </>
  );
}
