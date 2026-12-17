/**
 * Cloudflare Turnstile tokens for Supabase Auth CAPTCHA protection.
 *
 * Off until VITE_TURNSTILE_SITE_KEY is set: getCaptchaToken() then returns undefined and auth calls
 * are sent as before. Rollout order matters: deploy with the site key first, then turn on CAPTCHA
 * (Turnstile + secret key) in Supabase Auth; the reverse order makes every e-mail sign-in fail.
 *
 * Solving a Turnstile check takes a few seconds, so auth pages call prepareCaptcha() on mount:
 * the check runs in the background while the visitor types, and the submit button gets a token
 * that is already waiting. Each token is single-use; after one is taken the next is solved in
 * the background (for a retry after a wrong password). With appearance "interaction-only" most
 * people never see a widget; when Cloudflare wants a check, a panel appears over the page, but
 * only once the visitor has pressed submit.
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
/** How long a waiting submit may take, including a challenge the visitor has to answer. */
const TIMEOUT_MS = 60_000;
/** Turnstile tokens are valid for 300 s; stop handing one out a little before that. */
const TOKEN_MAX_AGE_MS = 240_000;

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

/** One solve: its widget host, whether Cloudflare wants the visitor to act, and its result. */
type Solve = {
  promise: Promise<string>;
  needsInteraction: boolean;
  host: HTMLElement | null;
};

let current: Solve | null = null;
let ready: { token: string; at: number } | null = null;
/** Auth forms on screen that want a token kept ready. */
let wanted = 0;
/** Submits currently waiting for a token. */
let waiting = 0;
let refreshTimer: number | undefined;

function showPanel(s: Solve) {
  if (s.needsInteraction && waiting > 0) s.host?.classList.add('visible');
}

function startSolve(): Solve {
  const solve: Solve = { promise: Promise.resolve(''), needsInteraction: false, host: null };
  solve.promise = (async () => {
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
    const label = document.createElement('p');
    label.className = 'captcha-label';
    label.textContent = 'ยืนยันว่าไม่ใช่บอท แตะช่องด้านล่างเพื่อดำเนินการต่อ';
    const slot = document.createElement('div');
    slot.className = 'captcha-slot';
    panel.append(label, slot);
    host.appendChild(panel);
    document.body.appendChild(host);
    solve.host = host;

    return new Promise<string>((resolve, reject) => {
      let widgetId = '';
      const done = (fn: () => void) => {
        try { if (widgetId) api.remove(widgetId); } catch { /* already gone */ }
        host.remove();
        solve.host = null;
        fn();
      };
      widgetId = api.render(slot, {
        sitekey: SITE_KEY,
        action: 'auth',
        appearance: 'interaction-only',
        'refresh-expired': 'manual',
        'before-interactive-callback': () => {
          solve.needsInteraction = true;
          showPanel(solve);
        },
        callback: (token: string) => done(() => resolve(token)),
        'error-callback': () => done(() => reject(appErr('AUTH-011', 400))),
        'timeout-callback': () => done(() => reject(appErr('AUTH-011', 408))),
        'expired-callback': () => done(() => reject(appErr('AUTH-011', 408))),
      });
    });
  })();
  return solve;
}

function tokenFresh(): boolean {
  return Boolean(ready && Date.now() - ready.at < TOKEN_MAX_AGE_MS);
}

/** Make sure a token is ready or being solved, while some auth form wants one. */
function ensureWarm(): void {
  if (!wanted || current || tokenFresh()) return;
  const solve = startSolve();
  current = solve;
  solve.promise.then(
    (token) => {
      if (current !== solve) return;
      current = null;
      ready = { token, at: Date.now() };
      window.clearTimeout(refreshTimer);
      refreshTimer = window.setTimeout(() => {
        ready = null;
        ensureWarm();
      }, TOKEN_MAX_AGE_MS);
    },
    () => {
      if (current === solve) current = null;
    },
  );
}

/**
 * Start solving a check in the background while an auth form is on screen, so submit does not
 * wait for Cloudflare. Returns the cleanup for useEffect.
 */
export function prepareCaptcha(): () => void {
  if (!SITE_KEY || typeof window === 'undefined') return () => undefined;
  wanted += 1;
  ensureWarm();
  return () => {
    wanted = Math.max(0, wanted - 1);
  };
}

/** Fetch the Turnstile script only (no check is solved), for signed-out visitors on any page. */
export function warmupCaptcha(): void {
  if (!SITE_KEY || typeof window === 'undefined') return;
  void loadTurnstile().catch(() => undefined);
}

function takeReady(): string | undefined {
  if (!tokenFresh()) {
    ready = null;
    return undefined;
  }
  const token = ready!.token;
  ready = null;
  window.clearTimeout(refreshTimer);
  // Solve the next one now, for a retry after a wrong password.
  window.setTimeout(ensureWarm, 0);
  return token;
}

/** A fresh Turnstile token for one auth request, or undefined when CAPTCHA is not configured. */
export async function getCaptchaToken(_action: string): Promise<string | undefined> {
  if (!SITE_KEY || typeof window === 'undefined') return undefined;
  const now = takeReady();
  if (now) return now;

  const solve = current ?? startSolve();
  current = solve;
  waiting += 1;
  showPanel(solve);
  let timer: number | undefined;
  try {
    const token = await Promise.race([
      solve.promise,
      new Promise<never>((_, reject) => {
        timer = window.setTimeout(() => reject(appErr('AUTH-011', 408)), TIMEOUT_MS);
      }),
    ]);
    // The background bookkeeping may have stored this token as ready; it is ours now.
    if (ready?.token === token) {
      ready = null;
      window.clearTimeout(refreshTimer);
    }
    if (current === solve) current = null;
    window.setTimeout(ensureWarm, 0);
    return token;
  } catch (e) {
    if (current === solve) {
      current = null;
      solve.host?.remove();
    }
    throw e;
  } finally {
    window.clearTimeout(timer);
    waiting = Math.max(0, waiting - 1);
    if (!waiting) solve.host?.classList.remove('visible');
  }
}
