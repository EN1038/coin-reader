import { useEffect, useMemo, useState } from 'react';
import { useParams } from 'react-router-dom';
import { Topbar } from '../../components/Topbar';
import { IdentityCardPreview } from '../../components/IdentityCardPreview';
import { toast } from '../../components/Toast';
import { errMessage } from '../../context/AppContext';
import { IDENTITY_EXPORT_SIZES, buildIdentityCardModel } from '../../lib/identityCardExport';
import { api } from '../../lib/supabase';

export function PublicIdentitySharePage() {
  const { token } = useParams();
  const [card, setCard] = useState<Record<string, unknown> | null>(null);
  const [missing, setMissing] = useState(false);

  useEffect(() => {
    const fetchCard = api.collectionGetPublicIdentityCard;
    if (!token || !fetchCard) return;
    (async () => {
      try {
        setCard(await fetchCard(token));
      } catch (err) {
        setMissing(true);
        toast.error(errMessage(err));
      }
    })();
  }, [token]);

  const model = useMemo(
    () => (card
      ? buildIdentityCardModel(card, { kind: card.kind === 'creator' ? 'creator' : 'reader' })
      : null),
    [card],
  );

  return (
    <>
      <Topbar title="Identity Card" back="/" showCoin={false} />
      <div className="pad collection-page">
        {missing || !model ? (
          <div className="card pad center">ไม่พบการ์ดหรือลิงก์ถูกเพิกถอน</div>
        ) : (
          <div className="card pad">
            <IdentityCardPreview model={model} size={IDENTITY_EXPORT_SIZES[0]} />
            <p className="field-hint center" style={{ marginTop: 12 }}>แสดงเฉพาะฟิลด์ที่เจ้าของการ์ดเลือกเปิดเผย</p>
          </div>
        )}
      </div>
    </>
  );
}
