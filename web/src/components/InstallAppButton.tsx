import { useEffect, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { toast } from './Toast';
import { IconChevronRight, IconInstall, IconX } from './icons';
import {
  getPwaSnapshot,
  promptPwaInstall,
  subscribePwa,
} from '../lib/pwa';

type InstallVariant = 'profile' | 'guest' | 'footer' | 'settings';

function usePwaInstall() {
  return useSyncExternalStore(subscribePwa, getPwaSnapshot, getPwaSnapshot);
}

export function InstallAppButton({ variant = 'profile' }: { variant?: InstallVariant }) {
  const pwa = usePwaInstall();
  const [guideOpen, setGuideOpen] = useState(false);

  useEffect(() => {
    if (!guideOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setGuideOpen(false);
    };
    document.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = prev;
    };
  }, [guideOpen]);

  if (pwa.installed) return null;

  async function onInstall() {
    if (pwa.ios) {
      setGuideOpen(true);
      return;
    }
    if (pwa.canPrompt) {
      const outcome = await promptPwaInstall();
      if (outcome === 'accepted') toast.ok('ติดตั้งแอปแล้ว');
      return;
    }
    setGuideOpen(true);
  }

  const label = 'ติดตั้งแอป';
  const hint = pwa.ios ? 'เพิ่มไปยังหน้าจอโฮม' : 'เปิดจากหน้าจอหลักได้เหมือนแอป';

  return (
    <>
      {variant === 'profile' ? (
        <button type="button" className="profile-link" onClick={() => { void onInstall(); }}>
          <span className="profile-link-ic" aria-hidden><IconInstall size={18} /></span>
          <span className="profile-link-copy">
            <strong>{label}</strong>
            <small>{hint}</small>
          </span>
          <IconChevronRight size={18} className="profile-link-chev" />
        </button>
      ) : null}

      {variant === 'guest' ? (
        <button type="button" className="profile-link profile-link-plain" onClick={() => { void onInstall(); }}>
          <span>{label}</span>
          <IconChevronRight size={18} className="profile-link-chev" />
        </button>
      ) : null}

      {variant === 'footer' ? (
        <button type="button" className="site-footer-guide" onClick={() => { void onInstall(); }}>
          <IconInstall size={16} />
          <span>{label}</span>
        </button>
      ) : null}

      {variant === 'settings' ? (
        <button type="button" className="item" onClick={() => { void onInstall(); }}>
          <div>
            {label}
            <div className="sub">{hint}</div>
          </div>
          <span className="r">
            <IconChevronRight size={18} className="settings-row-ic" />
          </span>
        </button>
      ) : null}

      {guideOpen ? createPortal(
        <div className="install-sheet-bg" onClick={() => setGuideOpen(false)} role="presentation">
          <div
            className="install-sheet"
            role="dialog"
            aria-modal="true"
            aria-labelledby="install-sheet-title"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="install-sheet-head">
              <h2 id="install-sheet-title">ติดตั้ง Stock Comic</h2>
              <button type="button" className="install-sheet-close" onClick={() => setGuideOpen(false)} aria-label="ปิด">
                <IconX size={18} />
              </button>
            </div>
            {pwa.ios ? (
              <ol className="install-sheet-steps">
                <li>เปิดเว็บนี้ใน Safari</li>
                <li>กดปุ่มแชร์ด้านล่างของหน้าจอ</li>
                <li>เลือก เพิ่มไปยังหน้าจอโฮม แล้วกด เพิ่ม</li>
              </ol>
            ) : (
              <ol className="install-sheet-steps">
                <li>เปิดเมนูของเบราว์เซอร์</li>
                <li>เลือกติดตั้งแอป หรือเพิ่มไปยังหน้าจอหลัก</li>
                <li>ยืนยันการติดตั้ง แล้วเปิดจากไอคอนบนหน้าจอ</li>
              </ol>
            )}
            <button type="button" className="btn btn-primary btn-block" onClick={() => setGuideOpen(false)}>
              เข้าใจแล้ว
            </button>
          </div>
        </div>,
        document.body,
      ) : null}
    </>
  );
}
