/**
 * Cloudflare Turnstile tokens for Supabase Auth CAPTCHA protection.
 *
 * Off until VITE_TURNSTILE_SITE_KEY is set: getCaptchaToken() then returns undefined and auth calls
 * are sent as before. Rollout order matters: deploy with the site key first, then turn on CAPTCHA
 * (Turnstile + secret key) in Supabase Auth; the reverse order makes every e-mail sign-in fail.
 *
 * Each token is single-use, so a fresh widget is rendered per auth request. With
 * appearance "interaction-only" most people never see it; when Cloudflare wants a check, a small
 * panel with the challenge appears over the page.
 */
import { appErr } from './errors/AppError';

type TurnstileApi = {
  render: (el: HTMLElement, opts: Record<string, unknown>) => string;
  remove: (id: string) => void;
};

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

const SITE_KEY = (import.meta.env.VITE_TURNSTILE_SITE_KEY as string | undefined)?.trim() || '';
const SCRIPT_SRC = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
const TIMEOUT_MS = 60_000;

let scriptPromise: Promise<TurnstileApi> | null = null;

export function captchaEnabled(): boolean {
  return Boolean(SITE_KEY);
}

function loadTurnstile(): Promise<TurnstileApi> {
  if (window.turnstile) return Promise.resolve(window.turnstile);
  if (scriptPromise) return scriptPromise;
  scriptPromise = new Promise<TurnstileApi>((resolve, reject) => {
    const s = document.createElement('script');
    s.src = SCRIPT_SRC;
    s.async = true;
    s.defer = true;
    s.onload = () => (window.turnstile ? resolve(window.turnstile) : reject(new Error('turnstile missing')));
    s.onerror = () => reject(new Error('turnstile load failed'));
    document.head.appendChild(s);
  }).catch((e) => {
    scriptPromise = null;
    throw e;
  });
  return scriptPromise;
}

/** Prefetch the Turnstile script on the login screen so submit does not wait on CDN. */
export function warmupCaptcha(): void {
  if (!SITE_KEY || typeof window === 'undefined') return;
  void loadTurnstile().catch(() => undefined);
}

/** A fresh Turnstile token for one auth request, or undefined when CAPTCHA is not configured. */
export async function getCaptchaToken(action: string): Promise<string | undefined> {
  if (!SITE_KEY || typeof window === 'undefined') return undefined;
  let api: TurnstileApi;
  try {
    api = await loadTurnstile();
  } catch {
    throw appErr('AUTH-011', 503);
  }

  const host = document.createElement('div');
  host.className = 'captcha-overlay';
  host.setAttribute('role', 'dialog');
  host.setAttribute('aria-label', 'ยืนยันว่าไม่ใช่บอท');
  const panel = document.createElement('div');
  panel.className = 'captcha-panel';
  host.appendChild(panel);
  document.body.appendChild(host);

  return new Promise<string>((resolve, reject) => {
    let widgetId = '';
    const done = (fn: () => void) => {
      window.clearTimeout(timer);
      try { if (widgetId) api.remove(widgetId); } catch { /* already gone */ }
      host.remove();
      fn();
    };
    const timer = window.setTimeout(() => done(() => reject(appErr('AUTH-011', 408))), TIMEOUT_MS);
    widgetId = api.render(panel, {
      sitekey: SITE_KEY,
      action,
      appearance: 'interaction-only',
      'before-interactive-callback': () => host.classList.add('visible'),
      callback: (token: string) => done(() => resolve(token)),
      'error-callback': () => done(() => reject(appErr('AUTH-011', 400))),
      'timeout-callback': () => done(() => reject(appErr('AUTH-011', 408))),
    });
  });
}
