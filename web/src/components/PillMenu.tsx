import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { IconChevronDown } from './icons';

export type PillMenuOption<T extends string = string> = {
  value: T;
  label: string;
  icon?: ReactNode;
};

const GAP = 8;
const EDGE = 8;

/**
 * Dropdown แบบเดียวกับ navbar หมวดหมู่ — ใช้ซ้ำได้ทั้ง CMS / ฟอร์ม
 * แผงตัวเลือกถูก render ที่ document.body (portal, position:fixed) จึงไม่ถูกตัดโดยการ์ด/ตาราง
 * ที่มี overflow:auto และไม่ถูกตารางทับ
 */
export function PillMenu<T extends string>({
  value,
  options,
  onChange,
  ariaLabel,
  className = '',
  align = 'left',
}: {
  value: T;
  options: PillMenuOption<T>[];
  onChange: (value: T) => void;
  ariaLabel?: string;
  className?: string;
  align?: 'left' | 'right';
}) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<CSSProperties | null>(null);
  const [inCreatorShell, setInCreatorShell] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const current = options.find((o) => o.value === value) ?? options[0];

  useLayoutEffect(() => {
    if (!open) return;
    function place() {
      const trigger = rootRef.current;
      if (!trigger) return;
      const r = trigger.getBoundingClientRect();
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const below = vh - r.bottom - GAP - EDGE;
      const above = r.top - GAP - EDGE;
      const openUp = below < 200 && above > below;
      const maxHeight = Math.max(120, Math.min(360, vh * 0.7, openUp ? above : below));
      const next: CSSProperties = { position: 'fixed', maxHeight };
      if (openUp) next.bottom = vh - r.top + GAP;
      else next.top = r.bottom + GAP;
      if (align === 'right') next.right = Math.max(EDGE, vw - r.right);
      else next.left = Math.max(EDGE, Math.min(r.left, vw - 200 - EDGE));
      setPos(next);
    }
    setInCreatorShell(Boolean(rootRef.current?.closest('.creator-shell')));
    place();
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [open, align]);

  useEffect(() => {
    if (!open) return;
    function onDoc(e: MouseEvent) {
      const t = e.target as Node;
      if (rootRef.current?.contains(t) || panelRef.current?.contains(t)) return;
      setOpen(false);
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') setOpen(false);
    }
    document.addEventListener('mousedown', onDoc);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDoc);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const panel = open && pos ? (
    <div
      ref={panelRef}
      className={`pill-menu-panel pill-menu-panel-floating${inCreatorShell ? ' in-creator-shell' : ''}`}
      style={pos}
      role="listbox"
      aria-label={ariaLabel}
    >
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="option"
          aria-selected={o.value === value}
          className={o.value === value ? 'on' : undefined}
          onClick={() => {
            onChange(o.value);
            setOpen(false);
          }}
        >
          {o.icon}
          <span>{o.label}</span>
        </button>
      ))}
    </div>
  ) : null;

  return (
    <div
      className={`pill-menu${open ? ' open' : ''}${className ? ` ${className}` : ''}`}
      ref={rootRef}
    >
      <button
        type="button"
        className={`pill-menu-trigger${open ? ' on' : ''}`}
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-label={ariaLabel}
        onClick={() => setOpen((v) => !v)}
      >
        {current?.icon}
        <span>{current?.label ?? value}</span>
        <IconChevronDown size={14} className="pill-menu-chevron" />
      </button>
      {panel && createPortal(panel, document.body)}
    </div>
  );
}
