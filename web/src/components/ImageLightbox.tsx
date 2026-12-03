import { useEffect } from 'react';
import { IconX } from './icons';
import { Portal } from './Portal';

type ImageLightboxProps = {
  open: boolean;
  src: string | null;
  alt: string;
  onClose: () => void;
};

/** Fullscreen image viewer (cover zoom, etc.). */
export function ImageLightbox({ open, src, alt, onClose }: ImageLightboxProps) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = prev;
    };
  }, [open, onClose]);

  if (!open || !src) return null;

  return (
    <Portal>
      <div
        className="img-lightbox"
        role="dialog"
        aria-modal="true"
        aria-label={alt || 'ดูรูปใหญ่'}
        onClick={onClose}
      >
        <button
          type="button"
          className="img-lightbox-close"
          aria-label="ปิด"
          onClick={onClose}
        >
          <IconX size={20} />
        </button>
        <img
          className="img-lightbox-img"
          src={src}
          alt={alt}
          onClick={(e) => e.stopPropagation()}
        />
      </div>
    </Portal>
  );
}
