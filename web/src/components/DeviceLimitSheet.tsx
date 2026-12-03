import { useState } from 'react';
import { IconClock, IconDevices, IconPhone } from './icons';
import { MAX_USER_DEVICES } from '../lib/device';
import { relativeTime } from '../lib/format';
import type { UserDevice } from '../lib/types';
import { Portal } from './Portal';

export function DeviceLimitSheet({
  open,
  devices,
  busy,
  onPick,
  onCancel,
}: {
  open: boolean;
  devices: UserDevice[];
  busy?: boolean;
  onPick: (deviceId: string) => void;
  onCancel: () => void;
}) {
  const [selected, setSelected] = useState<string>('');

  if (!open) return null;

  return (
    <Portal>
    <div className="sheet-bg sheet-bg--center" role="presentation" onClick={busy ? undefined : onCancel}>
      <div
        className="sheet sheet--dialog device-limit-sheet"
        role="dialog"
        aria-modal="true"
        aria-label="เลือกอุปกรณ์ที่จะออกจากระบบ"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="handle" />
        <h2 className="device-limit-title">ครบ {MAX_USER_DEVICES} อุปกรณ์แล้ว</h2>
        <p className="device-limit-desc">
          เลือกเครื่องที่จะออกจากระบบ เพื่อใช้เครื่องนี้แทน (เหมือนระบบ Meb)
        </p>
        <div className="device-limit-list">
          {devices.map((d) => {
            const mobile = /android|ios|mobile/i.test(`${d.platform} ${d.label}`);
            const on = selected === d.id;
            return (
              <button
                key={d.id}
                type="button"
                className={`device-limit-row${on ? ' on' : ''}`}
                disabled={busy}
                onClick={() => setSelected(d.id)}
              >
                <span className={`devices-ic${on ? ' on' : ''}`} aria-hidden>
                  {mobile ? <IconPhone size={20} /> : <IconDevices size={20} />}
                </span>
                <span className="device-limit-meta">
                  <span className="device-limit-label">{d.label}</span>
                  <span className="device-limit-sub">
                    {d.platform}
                    <span className="devices-dot" aria-hidden />
                    <span className="devices-seen">
                      <IconClock size={14} />
                      {d.last_seen_at ? relativeTime(d.last_seen_at) : '—'}
                    </span>
                  </span>
                </span>
                <span className={`device-limit-radio${on ? ' on' : ''}`} aria-hidden />
              </button>
            );
          })}
          {!devices.length && (
            <p className="muted" style={{ fontSize: 13, textAlign: 'center', padding: 12 }}>
              โหลดรายการอุปกรณ์ไม่สำเร็จ — ยกเลิกแล้วลองใหม่
            </p>
          )}
        </div>
        <div className="device-limit-actions">
          <button
            type="button"
            className="btn btn-primary btn-block"
            disabled={busy || !selected}
            onClick={() => onPick(selected)}
          >
            {busy ? 'กำลังสลับ…' : 'ใช้เครื่องนี้แทน'}
          </button>
          <button
            type="button"
            className="btn btn-ghost btn-block"
            disabled={busy}
            onClick={onCancel}
          >
            ยกเลิกการเข้าสู่ระบบ
          </button>
        </div>
      </div>
    </div>
    </Portal>
  );
}
