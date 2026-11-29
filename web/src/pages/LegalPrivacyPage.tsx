import { Link } from 'react-router-dom';
import { Topbar } from '../components/Topbar';
import { PRODUCT_NAME } from '../lib/brand';
import {
  LEGAL_PRIVACY_EFFECTIVE,
  LEGAL_PRIVACY_INTRO,
  LEGAL_PRIVACY_SECTIONS,
  LEGAL_PRIVACY_VERSION,
} from '../lib/legalPrivacy';

export function LegalPrivacyPage() {
  return (
    <>
      <Topbar title="ความเป็นส่วนตัว" back showCoin={false} />
      <div className="legal">
        <p className="ex" style={{ marginBottom: 12 }}>
          นโยบายความเป็นส่วนตัว (Privacy Policy) · {PRODUCT_NAME}
          {' · '}
          {LEGAL_PRIVACY_EFFECTIVE}
          {' · '}
          {LEGAL_PRIVACY_VERSION}
        </p>

        <p>{LEGAL_PRIVACY_INTRO}</p>

        {LEGAL_PRIVACY_SECTIONS.map((sec) => (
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
          ศูนย์ช่วยเหลือ: <Link to="/help">/help</Link>
          {' · '}
          ตั้งค่าบัญชี: <Link to="/me/settings">/me/settings</Link>
          {' · '}
          แจ้งละเมิด: <Link to="/legal/takedown">/legal/takedown</Link>
        </p>
      </div>
    </>
  );
}
