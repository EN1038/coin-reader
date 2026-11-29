import { BrandMascot } from './BrandAssets';
import { PRODUCT_NAME } from '../lib/brand';

type Variant = 'full' | 'page' | 'inline';

/**
 * Shared loading UI for route / page boot and in-content waits.
 * Prefer this over plain “กำลังโหลด…” text.
 */
export function PageLoading({
  label = 'กำลังโหลด…',
  variant = 'page',
  className = '',
}: {
  label?: string;
  variant?: Variant;
  className?: string;
}) {
  if (variant === 'inline') {
    return (
      <div className={`page-loading page-loading-inline${className ? ` ${className}` : ''}`} role="status" aria-live="polite">
        <span className="page-loading-spinner" aria-hidden />
        <span className="page-loading-label">{label}</span>
      </div>
    );
  }

  return (
    <div
      className={`page-loading page-loading-${variant}${className ? ` ${className}` : ''}`}
      role="status"
      aria-live="polite"
      aria-busy="true"
    >
      <div className="page-loading-stage">
        <div className="page-loading-orbit" aria-hidden>
          <span />
          <span />
          <span />
        </div>
        <div className="page-loading-mark">
          <BrandMascot size="md" className="page-loading-mascot" alt={PRODUCT_NAME} />
        </div>
      </div>
      <p className="page-loading-label">{label}</p>
    </div>
  );
}
