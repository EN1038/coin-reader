import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { IconCheck, IconInfo, IconWarning, IconX } from './icons';
import { setToastSink } from '../lib/errors/notify';

export type ToastKind = 'ok' | 'danger' | 'note';

export interface ToastItem {
  id: string;
  message: string;
  kind: ToastKind;
}

type PushFn = (message: string, kind?: ToastKind) => void;

const ToastCtx = createContext<PushFn | null>(null);

let pushRef: PushFn | null = null;

/** Imperative toast — use from any module after ToastProvider mounts */
export const toast = {
  show(message: string, kind: ToastKind = 'note') {
    pushRef?.(message, kind);
  },
  ok(message: string) {
    pushRef?.(message, 'ok');
  },
  error(message: string) {
    pushRef?.(message, 'danger');
  },
  info(message: string) {
    pushRef?.(message, 'note');
  },
};

export function useToast(): PushFn {
  const push = useContext(ToastCtx);
  if (!push) throw new Error('useToast outside ToastProvider');
  return push;
}

const TTL_MS = 3800;
/** error อยู่นานกว่า เพื่อให้ผู้ใช้ทันอ่านและจดรหัส (สเปก §0 #10) */
const TTL_DANGER_MS = 7000;

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const timers = useRef<Map<string, number>>(new Map());

  const dismiss = useCallback((id: string) => {
    setItems((prev) => prev.filter((t) => t.id !== id));
    const t = timers.current.get(id);
    if (t) {
      window.clearTimeout(t);
      timers.current.delete(id);
    }
  }, []);

  const push = useCallback<PushFn>((message, kind = 'note') => {
    const text = message.trim();
    if (!text) return;
    const id = `t-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setItems((prev) => [...prev.slice(-4), { id, message: text, kind }]);
    const handle = window.setTimeout(() => dismiss(id), kind === 'danger' ? TTL_DANGER_MS : TTL_MS);
    timers.current.set(id, handle);
  }, [dismiss]);

  useEffect(() => {
    pushRef = push;
    setToastSink({ error: (m) => push(m, 'danger'), info: (m) => push(m, 'note'), ok: (m) => push(m, 'ok') });
    return () => {
      pushRef = null;
      setToastSink(null);
      timers.current.forEach((h) => window.clearTimeout(h));
      timers.current.clear();
    };
  }, [push]);

  const value = useMemo(() => push, [push]);

  return (
    <ToastCtx.Provider value={value}>
      {children}
      <div className="toast-host" aria-live="polite" aria-relevant="additions">
        {items.map((t) => (
          <div key={t.id} className={`toast toast-${t.kind}`} role={t.kind === 'danger' ? 'alert' : 'status'}>
            <span className="toast-ic" aria-hidden>
              {t.kind === 'ok'
                ? <IconCheck size={16} />
                : t.kind === 'danger'
                  ? <IconWarning size={16} />
                  : <IconInfo size={16} />}
            </span>
            <span className="toast-msg">{t.message}</span>
            <button type="button" className="toast-close" aria-label="ปิด" onClick={() => dismiss(t.id)}>
              <IconX size={14} />
            </button>
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}
