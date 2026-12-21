type InstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
};

export type PwaInstallState = {
  installed: boolean;
  canPrompt: boolean;
  ios: boolean;
};

const listeners = new Set<() => void>();
let deferred: InstallPromptEvent | null = null;
let installed = false;
let started = false;
let snapshot: PwaInstallState = { installed: false, canPrompt: false, ios: false };

function isInstallPromptEvent(event: Event): event is InstallPromptEvent {
  return 'prompt' in event && typeof (event as InstallPromptEvent).prompt === 'function';
}

function isIosDevice() {
  if (typeof navigator === 'undefined') return false;
  return /iPad|iPhone|iPod/.test(navigator.userAgent)
    || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

function isStandaloneDisplay() {
  if (typeof window === 'undefined') return false;
  const nav = navigator as Navigator & { standalone?: boolean };
  return window.matchMedia('(display-mode: standalone)').matches
    || window.matchMedia('(display-mode: fullscreen)').matches
    || window.matchMedia('(display-mode: window-controls-overlay)').matches
    || nav.standalone === true;
}

function emit() {
  snapshot = {
    installed: installed || isStandaloneDisplay(),
    canPrompt: deferred !== null,
    ios: isIosDevice(),
  };
  listeners.forEach((listener) => listener());
}

export function startPwa() {
  if (started || typeof window === 'undefined') return;
  started = true;
  installed = isStandaloneDisplay();
  emit();

  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    if (!isInstallPromptEvent(event)) return;
    deferred = event;
    emit();
  });

  window.addEventListener('appinstalled', () => {
    deferred = null;
    installed = true;
    emit();
  });

  const standaloneQuery = window.matchMedia('(display-mode: standalone)');
  standaloneQuery.addEventListener('change', () => {
    installed = isStandaloneDisplay();
    emit();
  });

  if (import.meta.env.PROD && 'serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      void navigator.serviceWorker.register('/sw.js').catch(() => {
        /* Install still works from the manifest if registration fails. */
      });
    });
  }
}

export function subscribePwa(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getPwaSnapshot(): PwaInstallState {
  return snapshot;
}

if (typeof window !== 'undefined') startPwa();

export async function promptPwaInstall(): Promise<'accepted' | 'dismissed' | 'unavailable'> {
  if (!deferred) return 'unavailable';
  const promptEvent = deferred;
  deferred = null;
  emit();
  await promptEvent.prompt();
  const choice = await promptEvent.userChoice;
  if (choice.outcome === 'accepted') installed = true;
  emit();
  return choice.outcome;
}
