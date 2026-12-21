import { useState, useSyncExternalStore } from 'react';
import { toast } from './Toast';
import { IconChevronRight, IconInstall } from './icons';
import { InstallGuide } from './InstallGuide';
import {
  getPwaSnapshot,
  promptPwaInstall,
  subscribePwa,
} from '../lib/pwa';

type InstallVariant = 'profile' | 'guest' | 'footer' | 'settings';

export function usePwaInstall() {
  return useSyncExternalStore(subscribePwa, getPwaSnapshot, getPwaSnapshot);
}

export async function startInstallFlow(canPrompt: boolean, ios: boolean, openGuide: () => void) {
  if (ios || !canPrompt) {
    openGuide();
    return;
  }
  const outcome = await promptPwaInstall();
  if (outcome === 'accepted') toast.ok('ติดตั้งแอปแล้ว');
  if (outcome === 'unavailable') openGuide();
}

export function InstallAppButton({ variant = 'profile' }: { variant?: InstallVariant }) {
  const pwa = usePwaInstall();
  const [guideOpen, setGuideOpen] = useState(false);

  if (pwa.installed) return null;

  const label = 'ติดตั้งแอป';
  const hint = pwa.ios ? 'เพิ่มไปยังหน้าจอโฮม' : 'เปิดจากหน้าจอหลักได้เหมือนแอป';
  const onInstall = () => {
    void startInstallFlow(pwa.canPrompt, pwa.ios, () => setGuideOpen(true));
  };

  return (
    <>
      {variant === 'profile' ? (
        <button type="button" className="profile-link" onClick={onInstall}>
          <span className="profile-link-ic" aria-hidden><IconInstall size={18} /></span>
          <span className="profile-link-copy">
            <strong>{label}</strong>
            <small>{hint}</small>
          </span>
          <IconChevronRight size={18} className="profile-link-chev" />
        </button>
      ) : null}

      {variant === 'guest' ? (
        <button type="button" className="profile-link profile-link-plain" onClick={onInstall}>
          <span>{label}</span>
          <IconChevronRight size={18} className="profile-link-chev" />
        </button>
      ) : null}

      {variant === 'footer' ? (
        <button type="button" className="site-footer-guide" onClick={onInstall}>
          <IconInstall size={16} />
          <span>{label}</span>
        </button>
      ) : null}

      {variant === 'settings' ? (
        <button type="button" className="item" onClick={onInstall}>
          <div>
            {label}
            <div className="sub">{hint}</div>
          </div>
          <span className="r">
            <IconChevronRight size={18} className="settings-row-ic" />
          </span>
        </button>
      ) : null}

      <InstallGuide open={guideOpen} ios={pwa.ios} onClose={() => setGuideOpen(false)} />
    </>
  );
}
