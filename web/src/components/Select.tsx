import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { IconCheck, IconChevronDown, IconSearch } from './icons';

export type SelectOption<T extends string = string> = {
  value: T;
  label: string;
  disabled?: boolean;
  /** Optional leading mark (logo / icon) shown in trigger + list */
  icon?: ReactNode;
};

type SelectProps<T extends string> = {
  value: T;
  options: SelectOption<T>[];
  onChange: (value: T) => void;
  id?: string;
  disabled?: boolean;
  placeholder?: string;
  className?: string;
  size?: 'md' | 'sm';
  /** Type to filter options (combobox) */
  searchable?: boolean;
  'aria-label'?: string;
};

/** Shared field select — custom listbox so chevron + options can be styled. */
export function Select<T extends string>({
  value,
  options,
  onChange,
  id,
  disabled = false,
  placeholder,
  className,
  size = 'md',
  searchable = false,
  'aria-label': ariaLabel,
}: SelectProps<T>) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [panelPos, setPanelPos] = useState<{ top: number; left: number; width: number } | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const autoId = useId();
  const listboxId = `${autoId}-listbox`;
  const triggerId = id ?? `${autoId}-trigger`;
  const current = options.find((o) => o.value === value);
  const label = current?.label ?? placeholder ?? 'เลือก…';
  const currentIcon = current?.icon;

  const filtered = useMemo(() => {
    if (!searchable) return options;
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter((o) => o.label.toLowerCase().includes(q) || o.value.toLowerCase().includes(q));
  }, [options, query, searchable]);

  useEffect(() => {
    if (!open) return;
    function onDoc(e: MouseEvent) {
      const t = e.target as Node;
      if (rootRef.current?.contains(t) || listRef.current?.contains(t)) return;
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

  useEffect(() => {
    if (!open) {
      setQuery('');
      return;
    }
    if (searchable) {
      inputRef.current?.focus();
      setQuery('');
    }
  }, [open, searchable]);

  useLayoutEffect(() => {
    if (!open) {
      setPanelPos(null);
      return;
    }
    function measure() {
      const root = rootRef.current;
      const panel = listRef.current;
      if (!root) return;
      const trigger = root.getBoundingClientRect();
      const minW = trigger.width;
      const maxW = Math.min(360, window.innerWidth - 16);
      // Natural content width must not depend on the width we applied last time
      // (scrollWidth feedback made the panel shrink/grow on every scroll).
      let naturalW = minW;
      if (panel) {
        const prevWidth = panel.style.width;
        const prevMinWidth = panel.style.minWidth;
        panel.style.width = 'max-content';
        panel.style.minWidth = '0';
        naturalW = Math.ceil(panel.getBoundingClientRect().width);
        panel.style.width = prevWidth;
        panel.style.minWidth = prevMinWidth;
      }
      const panelH = panel?.offsetHeight || 280;
      const width = Math.max(minW, Math.min(maxW, naturalW));
      let left = trigger.left;
      left = Math.max(8, Math.min(left, window.innerWidth - width - 8));
      const gap = 6;
      const spaceBelow = window.innerHeight - trigger.bottom - gap;
      const placeUp = spaceBelow < Math.min(panelH, 200) && trigger.top > spaceBelow;
      const top = placeUp
        ? Math.max(8, trigger.top - gap - (panel?.offsetHeight || panelH))
        : Math.min(trigger.bottom + gap, window.innerHeight - 8);
      setPanelPos({ top, left, width });
    }
    function onScroll(e: Event) {
      // Scrolling the option list itself must not re-measure / resize the panel.
      if (e.target instanceof Node && listRef.current?.contains(e.target)) return;
      measure();
    }
    measure();
    window.addEventListener('resize', measure);
    window.addEventListener('scroll', onScroll, true);
    return () => {
      window.removeEventListener('resize', measure);
      window.removeEventListener('scroll', onScroll, true);
    };
  }, [open, filtered, searchable, query]);

  useEffect(() => {
    if (!open || !listRef.current) return;
    const selected = listRef.current.querySelector<HTMLElement>('[aria-selected="true"]');
    selected?.scrollIntoView({ block: 'nearest' });
  }, [open, filtered]);

  function pick(next: T) {
    onChange(next);
    setOpen(false);
    setQuery('');
  }

  function onTriggerKey(e: React.KeyboardEvent) {
    if (disabled) return;
    if (e.key === 'ArrowDown' || e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      setOpen(true);
    }
  }

  function openList() {
    if (!disabled) setOpen(true);
  }

  const panel = open && !disabled ? (
    <div
      ref={listRef}
      id={listboxId}
      className="ui-select-panel is-portal"
      role="listbox"
      aria-label={ariaLabel}
      style={{
        top: panelPos?.top ?? -9999,
        left: panelPos?.left ?? 0,
        width: panelPos?.width ?? undefined,
        minWidth: panelPos?.width,
        visibility: panelPos ? 'visible' : 'hidden',
      }}
    >
      {filtered.length === 0 ? (
        <div className="ui-select-empty muted">ไม่พบรายการที่ตรงกัน</div>
      ) : (
        filtered.map((o) => {
          const selected = o.value === value;
          return (
            <button
              key={o.value}
              type="button"
              role="option"
              aria-selected={selected}
              disabled={o.disabled}
              className={[
                'ui-select-option',
                selected ? 'is-selected' : '',
                o.disabled ? 'is-disabled' : '',
                o.icon ? 'has-icon' : '',
              ]
                .filter(Boolean)
                .join(' ')}
              onClick={() => {
                if (!o.disabled) pick(o.value);
              }}
            >
              {o.icon ? <span className="ui-select-leading" aria-hidden>{o.icon}</span> : null}
              <span className="ui-select-option-label">{o.label}</span>
              {selected ? <IconCheck size={16} className="ui-select-option-check" /> : null}
            </button>
          );
        })
      )}
    </div>
  ) : null;

  return (
    <div
      ref={rootRef}
      className={[
        'ui-select',
        size === 'sm' ? 'ui-select-sm' : '',
        open ? 'is-open' : '',
        disabled ? 'is-disabled' : '',
        searchable ? 'is-searchable' : '',
        className,
      ]
        .filter(Boolean)
        .join(' ')}
    >
      {searchable ? (
        <div
          className="ui-select-trigger ui-select-combobox"
          onClick={openList}
        >
          <IconSearch size={size === 'sm' ? 16 : 18} className="ui-select-search-ic" />
          <input
            ref={inputRef}
            id={triggerId}
            type="text"
            className="ui-select-combobox-input"
            disabled={disabled}
            role="combobox"
            aria-autocomplete="list"
            aria-expanded={open}
            aria-controls={listboxId}
            aria-haspopup="listbox"
            aria-label={ariaLabel}
            placeholder={placeholder ?? 'ค้นหา…'}
            value={open ? query : (current?.label ?? '')}
            onChange={(e) => {
              setQuery(e.target.value);
              if (!open) setOpen(true);
            }}
            onFocus={openList}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') {
                e.preventDefault();
                setOpen(true);
                const first = listRef.current?.querySelector<HTMLButtonElement>('button.ui-select-option:not(:disabled)');
                first?.focus();
              }
            }}
          />
          <IconChevronDown size={size === 'sm' ? 16 : 18} className="ui-select-chevron" />
        </div>
      ) : (
        <button
          type="button"
          id={triggerId}
          className="ui-select-trigger"
          disabled={disabled}
          aria-haspopup="listbox"
          aria-expanded={open}
          aria-controls={listboxId}
          aria-label={ariaLabel}
          onClick={() => !disabled && setOpen((v) => !v)}
          onKeyDown={onTriggerKey}
        >
          <span className={`ui-select-value${!current ? ' is-placeholder' : ''}`}>
            {currentIcon ? <span className="ui-select-leading" aria-hidden>{currentIcon}</span> : null}
            <span className="ui-select-value-text">{label}</span>
          </span>
          <IconChevronDown size={size === 'sm' ? 16 : 18} className="ui-select-chevron" />
        </button>
      )}
      {panel ? createPortal(panel, document.body) : null}
    </div>
  );
}
