/** Stable browser device key + UA labels for concurrent-login limits (max 5). */

import type { UserDevice } from './types';
import { ApiError } from './types';
import { isCode } from './errors';

export const MAX_USER_DEVICES = 5;

/** Devices attached to a DEVICE_LIMIT ApiError (for the replace picker). */
export function devicesFromLimitError(err: unknown): UserDevice[] {
  if (!(err instanceof ApiError) || !isCode(err, 'AUTH-014')) return [];
  const raw = err.extra?.devices;
  if (!Array.isArray(raw)) return [];
  return raw.filter((d): d is UserDevice =>
    Boolean(d && typeof d === 'object' && 'id' in d && 'label' in d),
  ) as UserDevice[];
}
const STORAGE_KEY = 'sm_device_key';

function randomKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID().replace(/-/g, '');
  }
  return `d${Date.now().toString(36)}${Math.random().toString(36).slice(2, 12)}`;
}

export function getDeviceKey(): string {
  try {
    const existing = localStorage.getItem(STORAGE_KEY)?.trim();
    if (existing && existing.length >= 8) return existing.slice(0, 128);
    const next = randomKey().slice(0, 128);
    localStorage.setItem(STORAGE_KEY, next);
    return next;
  } catch {
    return randomKey().slice(0, 128);
  }
}

export function parseDeviceMeta(ua = typeof navigator !== 'undefined' ? navigator.userAgent : ''): {
  label: string;
  platform: string;
  user_agent: string;
} {
  const raw = (ua || '').slice(0, 512);
  let browser = 'Browser';
  let ver = '';

  const edge = raw.match(/Edg\/([\d.]+)/);
  const opera = raw.match(/OPR\/([\d.]+)/);
  const chrome = raw.match(/Chrome\/([\d.]+)/);
  const firefox = raw.match(/Firefox\/([\d.]+)/);
  const safari = !chrome && raw.match(/Version\/([\d.]+).*Safari/);

  if (edge) {
    browser = 'Edge';
    ver = edge[1]!;
  } else if (opera) {
    browser = 'Opera';
    ver = opera[1]!;
  } else if (chrome) {
    browser = /Mobile/i.test(raw) ? 'Mobile Chrome' : 'Chrome';
    ver = chrome[1]!;
  } else if (firefox) {
    browser = /Mobile/i.test(raw) ? 'Mobile Firefox' : 'Firefox';
    ver = firefox[1]!;
  } else if (safari) {
    browser = /Mobile/i.test(raw) ? 'Mobile Safari' : 'Safari';
    ver = safari[1]!;
  }

  const major = ver.split('.')[0];
  const label = major ? `${browser} v${major}` : browser;

  let platform = 'Unknown';
  if (/Windows/i.test(raw)) platform = 'Windows';
  else if (/Android/i.test(raw)) platform = 'Android';
  else if (/iPhone|iPad|iPod/i.test(raw)) platform = 'iOS';
  else if (/Mac OS X|Macintosh/i.test(raw)) platform = 'macOS';
  else if (/Linux/i.test(raw)) platform = 'Linux';
  else if (typeof navigator !== 'undefined' && navigator.platform) {
    platform = navigator.platform.slice(0, 80) || 'Unknown';
  }

  return { label: label.slice(0, 120), platform: platform.slice(0, 80), user_agent: raw };
}

export function deviceRegisterPayload() {
  const meta = parseDeviceMeta();
  return {
    device_key: getDeviceKey(),
    label: meta.label,
    platform: meta.platform,
    user_agent: meta.user_agent,
  };
}
