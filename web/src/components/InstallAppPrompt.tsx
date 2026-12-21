import { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { IconInstall, IconX } from './icons';
import { InstallGuide } from './InstallGuide';
import { startInstallFlow, usePwaInstall } from './InstallAppButton';

const DISMISS_KEY = 'stockcomic-install-prompt';
const DISMISS_MS = 7 * 24 * 60 * 60 * 1000;
const HIDE_ON = [/^\/read\//, /^\/auth\//, /^\/writer/, /^\/admin/];

function dismissedRecently() {
  try {
    const at = Number(localStorage.getItem(DISMISS_KEY));
    return Number.isFinite(at) && Date.now() - at < DISMISS_MS;
  } catch {
    return false;
  }
}

function rememberDismiss() {
  try {
    localStorage.setItem(DISMISS_KEY, String(Date.now()));
  } catch {
    /* ignore */
  }
}

export function InstallAppPrompt() {
  const { pathname } = useLocation();
  const pwa = usePwaInstall();
  const [ready, setReady] = useState(false);
  const [hidden, setHidden] = useState(dismissedRecently);
  const [guideOpen, setGuideOpen] = useState(false);
  const blocked = HIDE_ON.some((pattern) => pattern.test(pathname));

  useEffect(() => {
    const timer = window.setTimeout(() => setReady(true), 900);
    return () => window.clearTimeout(timer);
  }, []);

  if (!ready || hidden || blocked || pwa.installed) return null;

  return (
    <>
      <aside className="install-prompt" role="dialog" aria-labelledby="install-prompt-title">
        <span className="install-prompt-ic" aria-hidden>
          <IconInstall size={20} />
        </span>
        <div className="install-prompt-copy">
          <strong id="install-prompt-title">ติดตั้ง Stock Comic</strong>
          <span>เปิดจากหน้าจอหลักได้เหมือนแอป</span>
        </div>
        <button
          type="button"
          className="btn btn-primary install-prompt-go"
          onClick={() => {
            void startInstallFlow(pwa.canPrompt, pwa.ios, () => setGuideOpen(true));
          }}
        >
          กดเพื่อติดตั้ง
        </button>
        <button
          type="button"
          className="install-prompt-close"
          aria-label="ปิด"
          onClick={() => {
            rememberDismiss();
            setHidden(true);
          }}
        >
          <IconX size={16} />
        </button>
      </aside>
      <InstallGuide open={guideOpen} ios={pwa.ios} onClose={() => setGuideOpen(false)} />
    </>
  );
}
