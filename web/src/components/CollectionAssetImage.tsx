import { useState } from 'react';
import { IconImage } from './icons';

type Props = {
  src?: string | null;
  alt: string;
  className?: string;
  fallbackLabel?: string;
};

/** Signed/collection asset image with graceful fallback (no broken-image icon). */
export function CollectionAssetImage({ src, alt, className, fallbackLabel = 'ไม่มีภาพ' }: Props) {
  const [failed, setFailed] = useState(false);
  const show = Boolean(src) && !failed;

  if (!show) {
    if (!fallbackLabel) return null;
    return (
      <span className={`collection-asset-fallback${className ? ` ${className}` : ''}`} role="img" aria-label={fallbackLabel}>
        <IconImage size={20} />
        <span>{fallbackLabel}</span>
      </span>
    );
  }

  return (
    <img
      src={src!}
      alt={alt}
      className={className}
      onError={() => setFailed(true)}
    />
  );
}
