import { useEffect, useRef, useState } from 'react';
import {
  renderIdentityCard,
  type IdentityCardModel,
  type IdentityExportSize,
} from '../lib/identityCardExport';

type Props = {
  model: IdentityCardModel;
  size: IdentityExportSize;
  className?: string;
};

/**
 * On-screen preview that draws with the SAME canvas renderer used for PNG export, so the preview
 * always matches the downloaded image. Scales down with CSS only.
 */
export function IdentityCardPreview({ model, size, className }: Props) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const run = { stale: false };
    void renderIdentityCard(canvas, model, size, () => run.stale)
      .then(() => { if (!run.stale) setFailed(false); })
      .catch(() => { if (!run.stale) setFailed(true); });
    return () => { run.stale = true; };
  }, [model, size]);

  const maxH = size.height > size.width ? 520 : undefined;

  return (
    <div className={['identity-card-preview', className].filter(Boolean).join(' ')}>
      <canvas
        ref={ref}
        role="img"
        aria-label={`ตัวอย่างการ์ด ${size.label}`}
        style={{
          display: 'block',
          width: '100%',
          height: 'auto',
          maxHeight: maxH,
          maxWidth: maxH ? maxH * (size.width / size.height) : '100%',
          margin: '0 auto',
          aspectRatio: `${size.width} / ${size.height}`,
          borderRadius: 18,
          boxShadow: 'var(--shadow-sm)',
          background: 'var(--surface)',
        }}
      />
      {failed ? <p className="field-hint danger">ไม่สามารถวาดตัวอย่างการ์ดได้</p> : null}
    </div>
  );
}
