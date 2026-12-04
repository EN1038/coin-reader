import { useEffect, useState } from 'react';
import { AdminPageHeader } from '../../components/AdminModal';
import { IconFacebook, IconLine, IconSocialX } from '../../components/icons';
import { TextInput } from '../../components/TextInput';
import { toast } from '../../components/Toast';
import { notifyCode, notifyError } from '../../lib/errors';
import {
  contactValuesFrom,
  emptyContactValues,
  SITE_CONTACT_KEYS,
  SITE_CONTACT_META,
  validateContactUrl,
  type SiteContactValues,
} from '../../lib/siteContactLinks';
import { api } from '../../lib/supabase';
import type { SiteContactKey } from '../../lib/types';
import { setSiteContactLinksCache } from '../../lib/useSiteContactLinks';

const ICONS: Record<SiteContactKey, typeof IconLine> = {
  facebook: IconFacebook,
  line: IconLine,
  x: IconSocialX,
};

export function AdminContactLinksPage() {
  const [values, setValues] = useState<SiteContactValues>(emptyContactValues);
  const [saved, setSaved] = useState<SiteContactValues>(emptyContactValues);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const rows = await api.getSiteContactLinks?.();
        if (!alive) return;
        const v = contactValuesFrom(rows);
        setValues(v);
        setSaved(v);
      } catch (e) {
        if (alive) notifyError(e);
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  const dirty = SITE_CONTACT_KEYS.some((k) => values[k].trim() !== saved[k]);

  async function onSave(e: React.FormEvent) {
    e.preventDefault();
    if (!api.adminSaveSiteContactLinks) {
      notifyCode('SYS-015');
      return;
    }
    for (const k of SITE_CONTACT_KEYS) {
      const bad = validateContactUrl(values[k]);
      if (bad) {
        notifyCode(bad);
        return;
      }
    }
    setBusy(true);
    try {
      const rows = await api.adminSaveSiteContactLinks({
        facebook: values.facebook.trim(),
        line: values.line.trim(),
        x: values.x.trim(),
      });
      const v = contactValuesFrom(rows);
      setValues(v);
      setSaved(v);
      setSiteContactLinksCache(rows);
      toast.ok('บันทึกช่องทางติดต่อแล้ว');
    } catch (err) {
      notifyError(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="admin-page">
      <AdminPageHeader
        title="ช่องทางติดต่อ"
        desc="ตั้งค่าลิงก์ Facebook · LINE · X ที่แสดงเป็นโลโก้ท้ายเว็บทุกหน้า — เว้นว่างเพื่อซ่อนโลโก้นั้น"
      />

      {loading ? (
        <p className="muted">กำลังโหลด…</p>
      ) : (
        <form className="card" onSubmit={onSave} style={{ padding: 16, display: 'grid', gap: 14, maxWidth: 820 }}>
          {SITE_CONTACT_META.map((m) => {
            const Icon = ICONS[m.key];
            return (
              <label key={m.key} className="field">
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                  <Icon size={20} />
                  {m.label}
                </span>
                <TextInput
                  inputMode="url"
                  value={values[m.key]}
                  onChange={(e) => setValues((v) => ({ ...v, [m.key]: e.target.value }))}
                  placeholder={m.placeholder}
                  maxLength={500}
                  autoComplete="off"
                  aria-label={`ลิงก์ ${m.label}`}
                />
              </label>
            );
          })}

          <p className="muted" style={{ fontSize: 12, margin: 0 }}>
            ต้องขึ้นต้นด้วย http:// หรือ https:// · บันทึกแล้วโลโก้จะเปลี่ยนท้ายเว็บทันที และเปิดลิงก์ในแท็บใหม่
          </p>

          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button type="submit" className="btn btn-primary" disabled={busy || !dirty}>
              {busy ? 'กำลังบันทึก…' : 'บันทึก'}
            </button>
            <button
              type="button"
              className="btn btn-ghost"
              disabled={busy || !dirty}
              onClick={() => setValues(saved)}
            >
              ย้อนกลับค่าที่บันทึกไว้
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
