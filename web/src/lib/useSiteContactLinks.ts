import { useEffect, useState } from 'react';
import { contactValuesFrom, type SiteContactValues } from './siteContactLinks';
import { api } from './supabase';
import type { SiteContactLink } from './types';

// แคชระดับโมดูล: ท้ายเว็บถูก mount ซ้ำทุกหน้า ไม่ต้องยิง API ใหม่ทุกครั้ง · แอดมินบันทึกแล้วอัปเดตแคชทันที
let cache: SiteContactValues | null = null;
let inflight: Promise<SiteContactValues> | null = null;
const listeners = new Set<(v: SiteContactValues) => void>();

function publish(v: SiteContactValues) {
  cache = v;
  listeners.forEach((fn) => fn(v));
}

export function loadSiteContactLinks(force = false): Promise<SiteContactValues> {
  if (!force && cache) return Promise.resolve(cache);
  if (!force && inflight) return inflight;
  const p = (async () => {
    try {
      const rows = await api.getSiteContactLinks?.();
      const v = contactValuesFrom(rows);
      publish(v);
      return v;
    } finally {
      inflight = null;
    }
  })();
  inflight = p;
  return p;
}

/** เรียกหลังแอดมินบันทึก เพื่อให้ท้ายเว็บเปลี่ยนตามโดยไม่ต้องรีเฟรช */
export function setSiteContactLinksCache(links: SiteContactLink[]) {
  publish(contactValuesFrom(links));
}

/** null = ยังโหลดไม่เสร็จ (หรือโหลดไม่สำเร็จ) — ท้ายเว็บจะไม่แสดงโลโก้ */
export function useSiteContactLinks(): SiteContactValues | null {
  const [values, setValues] = useState<SiteContactValues | null>(cache);
  useEffect(() => {
    listeners.add(setValues);
    void loadSiteContactLinks().catch(() => undefined);
    return () => {
      listeners.delete(setValues);
    };
  }, []);
  return values;
}
