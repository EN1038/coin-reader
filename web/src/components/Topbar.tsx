import { useNavigate } from 'react-router-dom';
import { CoinPill } from './CoinPill';
import { ThemeToggle } from './ThemeToggle';
import { IconBack } from './icons';

function canGoBackInApp(): boolean {
  if (typeof window === 'undefined') return false;
  const idx = (window.history.state as { idx?: number } | null)?.idx;
  if (typeof idx === 'number') return idx > 0;
  // Fallback when idx is missing (rare): length alone is unreliable across tabs
  return window.history.length > 1;
}

export function Topbar({
  title, back, right, showCoin = true, transparent,
}: {
  title?: React.ReactNode;
  /** true = history back (fallback `/`); string = history back with that path as fallback */
  back?: boolean | string;
  right?: React.ReactNode;
  showCoin?: boolean;
  transparent?: boolean;
}) {
  const nav = useNavigate();
  const showBack = back !== undefined && back !== false;
  const fallback = typeof back === 'string' ? back : '/';
  const rightSlot = right !== undefined
    ? right
    : showCoin
      ? <CoinPill />
      : <ThemeToggle compact />;

  return (
    <header className={transparent ? 'topbar topbar-transparent' : 'topbar'}>
      <div className="topbar-inner">
        {showBack && (
          <button
            type="button"
            className="icon-btn topbar-back"
            aria-label="ย้อนกลับ"
            onClick={() => {
              if (canGoBackInApp()) {
                nav(-1);
                return;
              }
              nav(fallback);
            }}
          >
            <IconBack />
          </button>
        )}
        <div className="title">{title}</div>
        <div className="topbar-right">
          {rightSlot}
        </div>
      </div>
    </header>
  );
}
