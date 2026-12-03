import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';

export type SlidingTabItem = {
  key: string;
  label: ReactNode;
  /** Spoken name when the visible label is abbreviated */
  ariaLabel?: string;
};

export function SlidingTabs({
  items,
  value,
  onChange,
  ariaLabel,
  className = '',
}: {
  items: SlidingTabItem[];
  value: string;
  onChange: (key: string) => void;
  ariaLabel: string;
  className?: string;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  const [ind, setInd] = useState({ left: 0, width: 0, top: 4, height: 0 });

  const move = () => {
    const root = rootRef.current;
    if (!root) return;
    const btn = root.querySelector<HTMLButtonElement>(`button[data-k="${CSS.escape(value)}"]`);
    if (!btn) return;
    setInd({
      left: btn.offsetLeft,
      width: btn.offsetWidth,
      top: btn.offsetTop,
      height: btn.offsetHeight,
    });
  };

  useLayoutEffect(() => {
    move();
  }, [value, items.length]);

  useEffect(() => {
    const onResize = () => move();
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [value, items.length]);

  return (
    <div ref={rootRef} className={`tabs ${className}`.trim()} role="tablist" aria-label={ariaLabel}>
      <span className="ind" style={{ left: ind.left, width: ind.width, top: ind.top, height: ind.height || undefined }} aria-hidden />
      {items.map((item) => (
        <button
          key={item.key}
          type="button"
          role="tab"
          data-k={item.key}
          aria-label={item.ariaLabel}
          aria-selected={value === item.key}
          onClick={() => onChange(item.key)}
        >
          {item.label}
        </button>
      ))}
    </div>
  );
}
