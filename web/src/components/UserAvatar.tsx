import { useEffect, useState } from 'react';
import { profileInitials } from '../lib/avatar';

export function UserAvatar({
  name,
  src,
  className = '',
  size,
}: {
  name: string;
  src?: string | null;
  className?: string;
  size?: number;
}) {
  const [broken, setBroken] = useState(false);
  const url = src?.trim() || '';
  /* Small circles only fit 1 glyph; keep 2 letters on larger avatars. */
  const initials = profileInitials(name, size != null && size < 28 ? 1 : 2);
  const style = size
    ? {
        width: size,
        height: size,
        fontSize: Math.max(9, Math.round(size * (size < 28 ? 0.42 : 0.34))),
      }
    : undefined;

  useEffect(() => {
    setBroken(false);
  }, [url]);

  if (url && !broken) {
    return (
      <img
        className={`user-av ${className}`.trim()}
        src={url}
        alt=""
        style={style}
        decoding="async"
        onError={() => setBroken(true)}
      />
    );
  }

  return (
    <div className={`user-av user-av--fallback ${className}`.trim()} style={style} aria-hidden>
      {initials}
    </div>
  );
}
