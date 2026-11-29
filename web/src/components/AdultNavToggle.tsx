import { Switch } from './Switch';
import { useAdultCatalog } from '../context/AdultCatalogContext';

/** Navbar control: show/hide 18+ catalog (enable requires age confirm). */
export function AdultNavToggle() {
  const { showAdult, requestEnable, disable } = useAdultCatalog();

  function toggle() {
    if (showAdult) disable();
    else requestEnable();
  }

  const label = showAdult ? 'ปิดการแสดงโซน 18+' : 'เปิดการแสดงโซน 18+';
  const title = showAdult ? 'กำลังแสดงโซน 18+' : 'ซ่อนโซน 18+';

  return (
    <>
      {/* Desktop / wide: labeled switch */}
      <div className="adult-nav-toggle adult-nav-wide" title={title}>
        <span className={`adult-nav-label${showAdult ? ' is-on' : ''}`} aria-hidden>
          18+
        </span>
        <Switch
          checked={showAdult}
          aria-label={label}
          onChange={(next) => {
            if (next) requestEnable();
            else disable();
          }}
        />
      </div>

      {/* Phone: icon button that swaps on/off */}
      <button
        type="button"
        className={`icon-btn header-tool-btn adult-nav-compact${showAdult ? ' is-on' : ''}`}
        aria-label={label}
        aria-pressed={showAdult}
        title={title}
        onClick={toggle}
      >
        <span className="adult-nav-compact-txt" aria-hidden>18+</span>
      </button>
    </>
  );
}
