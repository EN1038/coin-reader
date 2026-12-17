import { Link, useOutletContext } from 'react-router-dom';
import { Badge } from '../../components/Badge';
import { IdentityCardEditor } from '../../components/IdentityCardEditor';
import { Topbar } from '../../components/Topbar';
import { UserAvatar } from '../../components/UserAvatar';
import { IconCalendar } from '../../components/icons';
import { useApp } from '../../context/AppContext';
import type { AuthorRecord } from '../../lib/types';
import { requireApprovedAuthor } from './WriterLayout';

const TYPE_TH: Record<string, string> = {
  novel: 'นิยาย',
  manga: 'มังงะ',
  comic: 'คอมมิค',
  translation: 'Fan-Comic',
  original: 'ผลงานต้นฉบับ',
};

/** Creator Identity Card — same editor as the reader card, p_kind='creator'. No finance / payout / reader transaction data. */
export function WriterIdentityPage() {
  const { author } = useOutletContext<{ author?: AuthorRecord }>();
  const { user } = useApp();
  const gate = requireApprovedAuthor(author);
  if (gate) return <>{gate}</>;

  const penName = author?.display_name || user?.display_name || 'Creator';
  const types = (author?.content_types ?? []).map((t) => TYPE_TH[t] ?? t);

  return (
    <>
      <Topbar title="Creator Identity Card" back="/writer" showCoin={false} />
      <div className="pad collection-page">
        <div className="card pad">
          <div style={{ display: 'flex', gap: 14, alignItems: 'center', flexWrap: 'wrap' }}>
            <UserAvatar name={penName} src={user?.avatar_url} size={56} />
            <div style={{ display: 'grid', gap: 6 }}>
              <strong style={{ fontSize: 18 }}>{penName}</strong>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                <Badge kind="note">Creator</Badge>
                {types.map((t) => <Badge key={t}>{t}</Badge>)}
              </div>
            </div>
          </div>
          <p className="field-hint" style={{ marginTop: 12 }}>
            การ์ด Creator แสดงได้เฉพาะ ชื่อ · รูปโปรไฟล์ · Bio · หมวดที่เผยแพร่ · จำนวนผลงาน/ตอนที่เผยแพร่ · ผู้ติดตาม ·
            ความสำเร็จเด่น · คอลเลกชันเด่น — ไม่แสดง Diamond ยอดถอน รายได้ หรือข้อมูลธุรกรรมของนักอ่านเด็ดขาด
          </p>
        </div>

        <IdentityCardEditor kind="creator" fallbackName={penName} />

        <Link to="/writer/yearly" className="btn btn-ghost">
          <IconCalendar size={16} /><span>สรุปรายปี Creator</span>
        </Link>
      </div>
    </>
  );
}
