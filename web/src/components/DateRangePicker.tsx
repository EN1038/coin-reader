import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { IconCalendar, IconChevronLeft, IconChevronRight } from './icons';

export type DateRangeValue = {
  from: string | null; // YYYY-MM-DD local
  to: string | null;
};

type Props = {
  value: DateRangeValue;
  onChange: (next: DateRangeValue) => void;
  className?: string;
  triggerClassName?: string;
  'aria-label'?: string;
};

const DOW = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'] as const;

const MONTH_EN = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

function pad2(n: number) {
  return String(n).padStart(2, '0');
}

export function toDateKey(d: Date): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

export function parseDateKey(key: string): Date {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}

function startOfDay(d: Date) {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

function addDays(d: Date, n: number) {
  const x = new Date(d);
  x.setDate(x.getDate() + n);
  return x;
}

function addMonths(d: Date, n: number) {
  return new Date(d.getFullYear(), d.getMonth() + n, 1);
}

function sameDay(a: Date, b: Date) {
  return a.getFullYear() === b.getFullYear()
    && a.getMonth() === b.getMonth()
    && a.getDate() === b.getDate();
}

function formatRangeLabel(value: DateRangeValue): string {
  if (!value.from && !value.to) return 'ช่วงวันที่';
  const fmt = (key: string) => parseDateKey(key).toLocaleDateString('th-TH', {
    timeZone: 'Asia/Bangkok',
    day: 'numeric',
    month: 'short',
    year: '2-digit',
  });
  if (value.from && value.to && value.from !== value.to) {
    return `${fmt(value.from)} – ${fmt(value.to)}`;
  }
  return fmt(value.from || value.to || '');
}

type Preset = {
  id: string;
  label: string;
  range: () => DateRangeValue;
};

function buildPresets(today: Date): Preset[] {
  const end = startOfDay(today);
  return [
    {
      id: '7d',
      label: '7 วันที่แล้ว',
      range: () => ({ from: toDateKey(addDays(end, -6)), to: toDateKey(end) }),
    },
    {
      id: '30d',
      label: '30 วันที่แล้ว',
      range: () => ({ from: toDateKey(addDays(end, -29)), to: toDateKey(end) }),
    },
    {
      id: '90d',
      label: '90 วันที่แล้ว',
      range: () => ({ from: toDateKey(addDays(end, -89)), to: toDateKey(end) }),
    },
    {
      id: 'this-month',
      label: 'เดือนนี้',
      range: () => ({
        from: toDateKey(new Date(end.getFullYear(), end.getMonth(), 1)),
        to: toDateKey(end),
      }),
    },
    {
      id: 'last-month',
      label: 'เดือนที่แล้ว',
      range: () => {
        const first = new Date(end.getFullYear(), end.getMonth() - 1, 1);
        const last = new Date(end.getFullYear(), end.getMonth(), 0);
        return { from: toDateKey(first), to: toDateKey(last) };
      },
    },
    {
      id: 'this-year',
      label: 'ปีนี้',
      range: () => ({
        from: toDateKey(new Date(end.getFullYear(), 0, 1)),
        to: toDateKey(end),
      }),
    },
  ];
}

function monthCells(year: number, month: number) {
  const first = new Date(year, month, 1);
  const startPad = first.getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const cells: Array<{ date: Date; inMonth: boolean }> = [];
  for (let i = 0; i < startPad; i += 1) {
    cells.push({ date: new Date(year, month, i - startPad + 1), inMonth: false });
  }
  for (let d = 1; d <= daysInMonth; d += 1) {
    cells.push({ date: new Date(year, month, d), inMonth: true });
  }
  while (cells.length % 7 !== 0) {
    const last = cells[cells.length - 1].date;
    cells.push({ date: addDays(last, 1), inMonth: false });
  }
  return cells;
}

function MonthGrid({
  year,
  month,
  value,
  hoverKey,
  onPick,
  onHover,
  showPrev,
  showNext,
  onPrev,
  onNext,
}: {
  year: number;
  month: number;
  value: DateRangeValue;
  hoverKey: string | null;
  onPick: (key: string) => void;
  onHover: (key: string | null) => void;
  showPrev?: boolean;
  showNext?: boolean;
  onPrev?: () => void;
  onNext?: () => void;
}) {
  const cells = useMemo(() => monthCells(year, month), [year, month]);
  const from = value.from ? parseDateKey(value.from) : null;
  const to = value.to ? parseDateKey(value.to) : null;
  const hover = hoverKey ? parseDateKey(hoverKey) : null;

  let previewFrom = from;
  let previewTo = to;
  if (from && !to && hover) {
    if (hover < from) {
      previewFrom = hover;
      previewTo = from;
    } else {
      previewTo = hover;
    }
  }

  return (
    <div className="ui-daterange-month">
      <div className="ui-daterange-month-head">
        {showPrev ? (
          <button type="button" className="ui-daterange-nav" aria-label="เดือนก่อน" onClick={onPrev}>
            <IconChevronLeft size={16} />
          </button>
        ) : <span className="ui-daterange-nav-spacer" />}
        <strong>{MONTH_EN[month]} {year}</strong>
        {showNext ? (
          <button type="button" className="ui-daterange-nav" aria-label="เดือนถัดไป" onClick={onNext}>
            <IconChevronRight size={16} />
          </button>
        ) : <span className="ui-daterange-nav-spacer" />}
      </div>
      <div className="ui-daterange-dow" aria-hidden>
        {DOW.map((d) => <span key={d}>{d}</span>)}
      </div>
      <div className="ui-daterange-grid">
        {cells.map(({ date, inMonth }) => {
          const key = toDateKey(date);
          const isStart = previewFrom ? sameDay(date, previewFrom) : false;
          const isEnd = previewTo ? sameDay(date, previewTo) : false;
          const inRange = Boolean(
            previewFrom && previewTo
            && date >= previewFrom
            && date <= previewTo,
          );
          return (
            <button
              key={key + String(inMonth)}
              type="button"
              className={[
                'ui-daterange-day',
                inMonth ? '' : 'is-out',
                inRange ? 'is-range' : '',
                isStart || isEnd ? 'is-edge' : '',
                isStart ? 'is-start' : '',
                isEnd ? 'is-end' : '',
              ].filter(Boolean).join(' ')}
              onClick={() => onPick(key)}
              onMouseEnter={() => onHover(key)}
              onMouseLeave={() => onHover(null)}
            >
              {date.getDate()}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** Shared date-range trigger + dual-month panel with presets. */
export function DateRangePicker({
  value,
  onChange,
  className,
  triggerClassName,
  'aria-label': ariaLabel = 'ช่วงวันที่',
}: Props) {
  const [open, setOpen] = useState(false);
  const [placement, setPlacement] = useState<'down' | 'up'>('down');
  const [panelPos, setPanelPos] = useState<{ top: number; left: number } | null>(null);
  const [draft, setDraft] = useState<DateRangeValue>(value);
  const [hoverKey, setHoverKey] = useState<string | null>(null);
  const today = useMemo(() => startOfDay(new Date()), []);
  const [view, setView] = useState(() => new Date(today.getFullYear(), today.getMonth(), 1));
  const rootRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const presets = useMemo(() => buildPresets(today), [today]);

  useEffect(() => {
    if (!open) return;
    setDraft(value);
    const anchor = value.from ? parseDateKey(value.from) : today;
    setView(new Date(anchor.getFullYear(), anchor.getMonth(), 1));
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
  }, [open, value, today]);

  useLayoutEffect(() => {
    if (!open) {
      setPlacement('down');
      setPanelPos(null);
      return;
    }
    function measure() {
      const root = rootRef.current;
      const panel = panelRef.current;
      if (!root || !panel) return;
      const trigger = root.getBoundingClientRect();
      const panelH = panel.offsetHeight || 320;
      const panelW = panel.offsetWidth || Math.min(640, window.innerWidth * 0.92);
      const gap = 8;
      const spaceBelow = window.innerHeight - trigger.bottom - gap;
      const spaceAbove = trigger.top - gap;
      const placeUp = spaceBelow < panelH && spaceAbove > spaceBelow;
      setPlacement(placeUp ? 'up' : 'down');
      let left = trigger.right - panelW;
      left = Math.max(8, Math.min(left, window.innerWidth - panelW - 8));
      const top = placeUp
        ? Math.max(8, trigger.top - gap - panelH)
        : Math.min(trigger.bottom + gap, window.innerHeight - panelH - 8);
      setPanelPos({ top, left });
    }
    measure();
    window.addEventListener('resize', measure);
    window.addEventListener('scroll', measure, true);
    return () => {
      window.removeEventListener('resize', measure);
      window.removeEventListener('scroll', measure, true);
    };
  }, [open, value.from, value.to, draft.from, draft.to, view]);

  function apply(next: DateRangeValue) {
    setDraft(next);
    onChange(next);
    setOpen(false);
    setHoverKey(null);
  }

  function pickDay(key: string) {
    if (!draft.from || (draft.from && draft.to)) {
      setDraft({ from: key, to: null });
      setHoverKey(null);
      return;
    }
    let from = draft.from;
    let to = key;
    if (parseDateKey(to) < parseDateKey(from)) {
      from = key;
      to = draft.from;
    }
    apply({ from, to });
  }

  function activePresetId() {
    if (!value.from || !value.to) return null;
    return presets.find((p) => {
      const r = p.range();
      return r.from === value.from && r.to === value.to;
    })?.id ?? null;
  }

  const left = view;
  const right = addMonths(view, 1);
  const hasRange = Boolean(value.from || value.to);

  return (
    <div
      ref={rootRef}
      className={[
        'ui-daterange',
        open ? 'is-open' : '',
        open && placement === 'up' ? 'is-up' : '',
        className,
      ].filter(Boolean).join(' ')}
    >
      <button
        type="button"
        className={['ui-daterange-trigger', triggerClassName, hasRange ? 'has-value' : ''].filter(Boolean).join(' ')}
        aria-label={ariaLabel}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        <IconCalendar size={16} />
        <span>{formatRangeLabel(value)}</span>
      </button>

      {open && createPortal(
        <div
          ref={panelRef}
          className={['ui-daterange-panel', 'is-portal', placement === 'up' ? 'is-up' : ''].filter(Boolean).join(' ')}
          role="dialog"
          aria-label="เลือกช่วงวันที่"
          style={{
            top: panelPos?.top ?? -9999,
            left: panelPos?.left ?? 0,
            visibility: panelPos ? 'visible' : 'hidden',
          }}
        >
          <aside className="ui-daterange-presets">
            <h3>ช่วงเวลาที่กำหนดไว้</h3>
            <ul>
              {presets.map((p) => (
                <li key={p.id}>
                  <button
                    type="button"
                    className={activePresetId() === p.id ? 'on' : ''}
                    onClick={() => apply(p.range())}
                  >
                    {p.label}
                  </button>
                </li>
              ))}
            </ul>
            {hasRange && (
              <button
                type="button"
                className="ui-daterange-clear"
                onClick={() => apply({ from: null, to: null })}
              >
                ล้างช่วงวันที่
              </button>
            )}
          </aside>
          <div className="ui-daterange-cals">
            <MonthGrid
              year={left.getFullYear()}
              month={left.getMonth()}
              value={draft}
              hoverKey={hoverKey}
              onPick={pickDay}
              onHover={setHoverKey}
              showPrev
              onPrev={() => setView((v) => addMonths(v, -1))}
            />
            <MonthGrid
              year={right.getFullYear()}
              month={right.getMonth()}
              value={draft}
              hoverKey={hoverKey}
              onPick={pickDay}
              onHover={setHoverKey}
              showNext
              onNext={() => setView((v) => addMonths(v, 1))}
            />
          </div>
        </div>,
        document.body,
      )}
    </div>
  );
}

/** Inclusive local-day filter helpers for ISO timestamps. */
export function inDateRange(iso: string, range: DateRangeValue): boolean {
  if (!range.from && !range.to) return true;
  const t = new Date(iso).getTime();
  if (range.from) {
    const start = parseDateKey(range.from).getTime();
    if (t < start) return false;
  }
  if (range.to) {
    const end = parseDateKey(range.to);
    end.setHours(23, 59, 59, 999);
    if (t > end.getTime()) return false;
  }
  return true;
}
