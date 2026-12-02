import { useEffect, useState } from 'react';
import { api } from '../lib/supabase';
import type { AutoUnlockState } from '../lib/types';
import { AUTO_UNLOCK_CONSENT_VERSION, autoUnlockLimitLabel } from '../lib/autoUnlock';
import { errMessage } from '../context/AppContext';
import { AutoUnlockSheet } from './AutoUnlockSheet';
import { IconBolt } from './icons';
import { toast } from './Toast';

/**
 * Auto-unlock control for the reader.
 * - Off: opens consent dialog (never flips directly).
 * - On: shows AUTO + remaining limit; one tap turns it off with no confirm.
 * - Hidden when the target chapter is already readable and auto is off
 *   (free, owned, or whole-work purchase with no new paid chapter).
 */
export function AutoUnlockToggle({
  target,
  onEnabled,
  className,
}: {
  target: { id: string; coin_price: number } | null;
  /** Called after auto was turned on (reader re-runs its unlock check) */
  onEnabled?: () => void;
  className?: string;
}) {
  const [state, setState] = useState<AutoUnlockState | null>(null);
  const [readable, setReadable] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const targetId = target?.id ?? null;

  useEffect(() => {
    if (!targetId) return;
    let cancelled = false;
    Promise.all([api.autoUnlockState(), api.isChapterUnlocked(targetId)])
      .then(([s, ok]) => {
        if (!cancelled) {
          setState(s);
          setReadable(ok);
        }
      })
      .catch(() => {
        if (!cancelled) setState(null);
      });
    return () => {
      cancelled = true;
    };
  }, [targetId]);

  if (!target || !state) return null;
  if (!state.enabled && readable) return null;

  async function turnOn(limit: number | null) {
    setBusy(true);
    try {
      const next = await api.setAutoUnlock({
        enabled: true,
        limit,
        consent_version: AUTO_UNLOCK_CONSENT_VERSION,
      });
      setState(next);
      setSheetOpen(false);
      toast.ok('เปิดปลดล็อกอัตโนมัติแล้ว');
      onEnabled?.();
    } catch (err) {
      toast.error(errMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function turnOff() {
    setBusy(true);
    try {
      const next = await api.setAutoUnlock({ enabled: false });
      setState(next);
      toast.ok('ปิดปลดล็อกอัตโนมัติแล้ว');
    } catch (err) {
      toast.error(errMessage(err));
    } finally {
      setBusy(false);
    }
  }

  const extraClass = className ? ` ${className}` : '';

  if (state.enabled) {
    return (
      <button
        type="button"
        className={`btn btn-coin auto-unlock-toggle${extraClass}`}
        onClick={() => void turnOff()}
        disabled={busy}
        aria-pressed="true"
        title="กดเพื่อปิดปลดล็อกอัตโนมัติ"
      >
        <IconBolt size={16} />
        <span className="auto-unlock-badge">AUTO</span>
        <span>{autoUnlockLimitLabel(state)}</span>
      </button>
    );
  }

  return (
    <>
      <button
        type="button"
        className={`btn btn-ghost auto-unlock-toggle${extraClass}`}
        onClick={() => setSheetOpen(true)}
        disabled={busy}
      >
        <IconBolt size={16} />
        <span>ปลดล็อกอัตโนมัติ</span>
      </button>
      {sheetOpen && (
        <AutoUnlockSheet
          price={target.coin_price}
          busy={busy}
          onConfirm={(limit) => void turnOn(limit)}
          onClose={() => setSheetOpen(false)}
        />
      )}
    </>
  );
}
