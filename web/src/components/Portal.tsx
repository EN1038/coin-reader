import { createPortal } from 'react-dom';
import type { ReactNode } from 'react';

/** Render children on document.body so position:fixed is viewport-relative. */
export function Portal({ children }: { children: ReactNode }) {
  if (typeof document === 'undefined') return null;
  return createPortal(children, document.body);
}
