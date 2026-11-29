import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Badge } from '../../components/Badge';
import { Checkbox } from '../../components/Checkbox';
import { Select } from '../../components/Select';
import { Switch } from '../../components/Switch';
import { TextArea, TextInput } from '../../components/TextInput';
import { toast } from '../../components/Toast';
import { IconPencil, IconPlus, IconRefresh, IconSave } from '../../components/icons';
import { errMessage } from '../../context/AppContext';
import { api } from '../../lib/supabase';

type Rec = Record<string, unknown>;
type Tab = 'rules' | 'templates' | 'wrapped';

const TABS: Array<{ id: Tab; label: string }> = [
  { id: 'rules', label: 'Identity Rules' },
  { id: 'templates', label: 'Card Templates' },
  { id: 'wrapped', label: 'Wrapped / Share Settings' },
];

const MATCH_KINDS = [
  { value: 'category', label: 'หมวดหมู่ (category)' },
  { value: 'content_type', label: 'ประเภทเนื้อหา (content_type)' },
  { value: 'work_origin', label: 'ที่มาผลงาน (work_origin)' },
];
const MATCH_VALUES: Record<string, Array<{ value: string; label: string }>> = {
  content_type: [{ value: 'novel', label: 'novel' }, { value: 'manga', label: 'manga' }],
  work_origin: [{ value: 'original', label: 'original' }, { value: 'translation', label: 'translation' }],
};

const CARD_KINDS = ['default', 'fantasy', 'romance', 'action', 'seasonal', 'creator', 'special'].map((k) => ({ value: k, label: k }));

const CARD_FIELDS: Array<{ key: string; label: string }> = [
  { key: 'display_name', label: 'ชื่อที่แสดง' },
  { key: 'avatar', label: 'รูปโปรไฟล์' },
  { key: 'identity_label', label: 'Identity Label (reader)' },
  { key: 'bio', label: 'Bio (creator)' },
  { key: 'cosmetics', label: 'กรอบ/พื้นหลัง' },
  { key: 'member_since', label: 'สมาชิกตั้งแต่' },
  { key: 'stats', label: 'สถิติ' },
  { key: 'top_categories', label: 'หมวดที่ชอบ/เผยแพร่' },
  { key: 'achievements', label: 'ความสำเร็จเด่น' },
];

function rec(v: unknown): Rec {
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as Rec) : {};
}

function slugOk(s: string): boolean {
  return /^[a-z0-9][a-z0-9-]{1,79}$/.test(s);
}

/* ───────────────────────── Identity rules ───────────────────────── */

type RuleDraft = {
  id: string | null;
  slug: string;
  display_name: string;
  description: string;
  match_kind: string;
  category_slug: string;
  match_value: string;
  min_affinity: string;
  priority: string;
  active: boolean;
};

const EMPTY_RULE: RuleDraft = {
  id: null, slug: '', display_name: '', description: '', match_kind: 'category',
  category_slug: '', match_value: '', min_affinity: '30', priority: '100', active: true,
};

function RulesTab() {
  const [rows, setRows] = useState<Rec[]>([]);
  const [draft, setDraft] = useState<RuleDraft>(EMPTY_RULE);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!api.adminListIdentityRules) return;
    try {
      setRows(await api.adminListIdentityRules());
    } catch (err) {
      toast.error(errMessage(err));
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  function edit(r: Rec) {
    setDraft({
      id: String(r.id),
      slug: String(r.slug ?? ''),
      display_name: String(r.display_name ?? ''),
      description: String(r.description ?? ''),
      match_kind: String(r.match_kind ?? 'category'),
      category_slug: r.category_slug ? String(r.category_slug) : '',
      match_value: r.match_value ? String(r.match_value) : '',
      min_affinity: String(r.min_affinity ?? '30'),
      priority: String(r.priority ?? '100'),
      active: r.active !== false,
    });
  }

  async function save() {
    if (!api.adminUpsertIdentityRule) return;
    const slug = draft.slug.trim().toLowerCase();
    if (!slugOk(slug)) { toast.error('slug ใช้ a-z 0-9 และ - (2–80 ตัว)'); return; }
    if (!draft.display_name.trim()) { toast.error('กรอกชื่อที่แสดง'); return; }
    const aff = Number(draft.min_affinity);
    const pri = Number(draft.priority);
    if (!(aff > 0 && aff <= 100)) { toast.error('Min affinity ต้องมากกว่า 0 และไม่เกิน 100'); return; }
    if (!Number.isInteger(pri) || pri < 0 || pri > 10000) { toast.error('Priority ต้องเป็นจำนวนเต็ม 0–10000'); return; }
    if (draft.match_kind === 'category' && !draft.category_slug.trim()) { toast.error('ระบุ category slug'); return; }
    if (draft.match_kind !== 'category' && !draft.match_value) { toast.error('เลือกค่าที่ต้องการจับคู่'); return; }

    setBusy(true);
    try {
      await api.adminUpsertIdentityRule(draft.id, {
        slug,
        display_name: draft.display_name.trim(),
        description: draft.description.trim(),
        match_kind: draft.match_kind,
        category_slug: draft.match_kind === 'category' ? draft.category_slug.trim().toLowerCase() : null,
        match_value: draft.match_kind === 'category' ? null : draft.match_value,
        min_affinity: aff,
        priority: pri,
        active: draft.active,
      });
      toast.ok(draft.id ? 'อัปเดต Rule แล้ว' : 'สร้าง Rule แล้ว');
      setDraft(EMPTY_RULE);
      await load();
    } catch (err) {
      toast.error(errMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function toggleActive(r: Rec, on: boolean) {
    if (!api.adminUpsertIdentityRule) return;
    setBusy(true);
    try {
      await api.adminUpsertIdentityRule(String(r.id), { active: on });
      toast.ok(on ? 'เปิดใช้ Rule' : 'ปิด Rule');
      await load();
    } catch (err) {
      toast.error(errMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <div className="card pad">
        <h2>{draft.id ? 'แก้ไข Identity Rule' : 'สร้าง Identity Rule'}</h2>
        <p className="muted" style={{ fontSize: 13 }}>
          Identity Label เป็นคำอธิบายสไตล์การอ่าน ไม่ใช่ Level / Rank / XP และไม่ปลดล็อกสิทธิ์ใด
        </p>
        <label className="field"><span>Slug</span>
          <TextInput value={draft.slug} onChange={(e) => setDraft({ ...draft, slug: e.target.value })} placeholder="fantasy-wanderer" />
        </label>
        <label className="field"><span>ชื่อที่แสดง</span>
          <TextInput value={draft.display_name} onChange={(e) => setDraft({ ...draft, display_name: e.target.value })} placeholder="Fantasy Wanderer" />
        </label>
        <label className="field"><span>คำอธิบาย</span>
          <TextArea rows={2} value={draft.description} onChange={(e) => setDraft({ ...draft, description: e.target.value })} maxLength={500} />
        </label>
        <label className="field"><span>จับคู่ด้วย</span>
          <Select
            value={draft.match_kind}
            onChange={(v) => setDraft({ ...draft, match_kind: String(v), match_value: '' })}
            options={MATCH_KINDS}
            aria-label="match kind"
          />
        </label>
        {draft.match_kind === 'category' ? (
          <label className="field"><span>Category slug</span>
            <TextInput value={draft.category_slug} onChange={(e) => setDraft({ ...draft, category_slug: e.target.value })} placeholder="fantasy" />
          </label>
        ) : (
          <label className="field"><span>ค่าที่จับคู่</span>
            <Select
              value={draft.match_value}
              onChange={(v) => setDraft({ ...draft, match_value: String(v) })}
              options={MATCH_VALUES[draft.match_kind] ?? []}
              placeholder="เลือก…"
              aria-label="match value"
            />
          </label>
        )}
        <label className="field"><span>Min affinity (%)</span>
          <TextInput type="number" min={1} max={100} step="0.01" value={draft.min_affinity} onChange={(e) => setDraft({ ...draft, min_affinity: e.target.value })} />
        </label>
        <label className="field"><span>Priority (น้อย = มาก่อน)</span>
          <TextInput type="number" min={0} max={10000} step={1} value={draft.priority} onChange={(e) => setDraft({ ...draft, priority: e.target.value })} />
        </label>
        <div className="field collection-switch-row">
          <span>เปิดใช้งาน</span>
          <Switch checked={draft.active} onChange={(on) => setDraft({ ...draft, active: on })} aria-label="active" />
        </div>
        <div className="collection-actions" style={{ justifyContent: 'flex-start' }}>
          <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void save()}>
            <IconSave size={16} /><span>{draft.id ? 'บันทึกการแก้ไข' : 'สร้าง Rule'}</span>
          </button>
          {draft.id ? (
            <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => setDraft(EMPTY_RULE)}>ยกเลิกการแก้ไข</button>
          ) : null}
        </div>
      </div>

      <div className="card pad">
        <div className="admin-section-head">
          <h2>Rules ทั้งหมด ({rows.length})</h2>
          <button type="button" className="btn btn-ghost" onClick={() => void load()}>
            <IconRefresh size={16} /><span>รีเฟรช</span>
          </button>
        </div>
        {rows.length === 0 ? <p className="muted">ยังไม่มี Rule</p> : (
          <div className="admin-table-wrap">
            <table className="admin-table">
              <thead>
                <tr>
                  <th>Label</th><th>จับคู่</th><th>Affinity</th><th>Priority</th><th>เปิด</th><th />
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={String(r.id)}>
                    <td><strong>{String(r.display_name)}</strong><div className="muted" style={{ fontSize: 12 }}>/{String(r.slug)}</div></td>
                    <td>{String(r.match_kind)}: {String(r.category_slug ?? r.match_value ?? '—')}</td>
                    <td>{String(r.min_affinity)}%</td>
                    <td>{String(r.priority)}</td>
                    <td><Switch checked={r.active !== false} disabled={busy} onChange={(on) => void toggleActive(r, on)} aria-label={`active ${String(r.slug)}`} /></td>
                    <td>
                      <button type="button" className="btn btn-ghost btn-sm" onClick={() => edit(r)}>
                        <IconPencil size={14} /><span>แก้ไข</span>
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </>
  );
}

/* ───────────────────────── Card templates ───────────────────────── */

type TplDraft = {
  id: string | null;
  slug: string;
  name: string;
  kind: string;
  accent: string;
  watermark: string;
  fields: string[];
  active: boolean;
  colorTheme: Rec;
  branding: Rec;
};

const EMPTY_TPL: TplDraft = {
  id: null, slug: '', name: '', kind: 'default', accent: '#7c6cff', watermark: 'Twilight Collection',
  fields: CARD_FIELDS.map((f) => f.key), active: true, colorTheme: { mode: 'auto' }, branding: { show_logo: true },
};

function TemplatesTab() {
  const [rows, setRows] = useState<Rec[]>([]);
  const [draft, setDraft] = useState<TplDraft>(EMPTY_TPL);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!api.adminListCardTemplates) return;
    try {
      setRows(await api.adminListCardTemplates());
    } catch (err) {
      toast.error(errMessage(err));
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  function edit(r: Rec) {
    const ct = rec(r.color_theme);
    const br = rec(r.branding);
    setDraft({
      id: String(r.id),
      slug: String(r.slug ?? ''),
      name: String(r.name ?? ''),
      kind: String(r.kind ?? 'default'),
      accent: typeof ct.accent === 'string' ? ct.accent : '#7c6cff',
      watermark: typeof br.watermark === 'string' ? br.watermark : '',
      fields: Array.isArray(r.supported_fields) ? (r.supported_fields as unknown[]).map(String) : [],
      active: r.active !== false,
      colorTheme: ct,
      branding: br,
    });
  }

  async function save() {
    if (!api.adminUpsertCardTemplate) return;
    const slug = draft.slug.trim().toLowerCase();
    if (!slugOk(slug)) { toast.error('slug ใช้ a-z 0-9 และ - (2–80 ตัว)'); return; }
    if (!draft.name.trim()) { toast.error('กรอกชื่อเทมเพลต'); return; }
    if (!/^#[0-9a-f]{6}$/i.test(draft.accent.trim())) { toast.error('สี Accent ต้องเป็นรูปแบบ #RRGGBB'); return; }
    if (draft.fields.length === 0) { toast.error('เลือกอย่างน้อย 1 ฟิลด์ที่เทมเพลตรองรับ'); return; }
    setBusy(true);
    try {
      await api.adminUpsertCardTemplate(draft.id, {
        slug,
        name: draft.name.trim(),
        kind: draft.kind,
        color_theme: { ...draft.colorTheme, accent: draft.accent.trim() },
        branding: { ...draft.branding, watermark: draft.watermark.trim() },
        supported_fields: draft.fields,
        active: draft.active,
      });
      toast.ok(draft.id ? 'อัปเดตเทมเพลตแล้ว' : 'สร้างเทมเพลตแล้ว');
      setDraft(EMPTY_TPL);
      await load();
    } catch (err) {
      toast.error(errMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function toggleActive(r: Rec, on: boolean) {
    if (!api.adminUpsertCardTemplate) return;
    setBusy(true);
    try {
      await api.adminUpsertCardTemplate(String(r.id), { active: on });
      toast.ok(on ? 'เปิดใช้เทมเพลต' : 'ปิดเทมเพลต');
      await load();
    } catch (err) {
      toast.error(errMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <div className="card pad">
        <h2>{draft.id ? 'แก้ไข Card Template' : 'สร้าง Card Template'}</h2>
        <label className="field"><span>Slug</span>
          <TextInput value={draft.slug} onChange={(e) => setDraft({ ...draft, slug: e.target.value })} placeholder="twilight-default" />
        </label>
        <label className="field"><span>ชื่อ</span>
          <TextInput value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
        </label>
        <label className="field"><span>ชนิด (kind)</span>
          <Select value={draft.kind} onChange={(v) => setDraft({ ...draft, kind: String(v) })} options={CARD_KINDS} aria-label="kind" />
        </label>
        <label className="field"><span>สี Accent (#RRGGBB)</span>
          <TextInput
            value={draft.accent}
            onChange={(e) => setDraft({ ...draft, accent: e.target.value })}
            leadingIcon={<span style={{ width: 14, height: 14, borderRadius: 4, background: /^#[0-9a-f]{6}$/i.test(draft.accent) ? draft.accent : 'transparent', border: '1px solid var(--line)' }} />}
          />
        </label>
        <label className="field"><span>Watermark</span>
          <TextInput value={draft.watermark} onChange={(e) => setDraft({ ...draft, watermark: e.target.value })} maxLength={40} />
        </label>
        <div className="field">
          <span>ฟิลด์ที่เทมเพลตรองรับ</span>
          <div style={{ display: 'grid', gap: 8, marginTop: 6 }}>
            {CARD_FIELDS.map((f) => (
              <Checkbox
                key={f.key}
                checked={draft.fields.includes(f.key)}
                onChange={(on) => setDraft({
                  ...draft,
                  fields: on ? [...draft.fields, f.key] : draft.fields.filter((x) => x !== f.key),
                })}
              >
                {f.label}
              </Checkbox>
            ))}
          </div>
        </div>
        <div className="field collection-switch-row">
          <span>เปิดใช้งาน</span>
          <Switch checked={draft.active} onChange={(on) => setDraft({ ...draft, active: on })} aria-label="active" />
        </div>
        <div className="collection-actions" style={{ justifyContent: 'flex-start' }}>
          <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void save()}>
            <IconSave size={16} /><span>{draft.id ? 'บันทึกการแก้ไข' : 'สร้างเทมเพลต'}</span>
          </button>
          {draft.id ? (
            <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => setDraft(EMPTY_TPL)}>
              <IconPlus size={14} /><span>สร้างใหม่แทน</span>
            </button>
          ) : null}
        </div>
      </div>

      <div className="card pad">
        <div className="admin-section-head">
          <h2>เทมเพลตทั้งหมด ({rows.length})</h2>
          <button type="button" className="btn btn-ghost" onClick={() => void load()}>
            <IconRefresh size={16} /><span>รีเฟรช</span>
          </button>
        </div>
        {rows.length === 0 ? <p className="muted">ยังไม่มีเทมเพลต</p> : (
          <div className="admin-table-wrap">
            <table className="admin-table">
              <thead>
                <tr><th>ชื่อ</th><th>Kind</th><th>Accent</th><th>เปิด</th><th /></tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const accent = rec(r.color_theme).accent;
                  return (
                    <tr key={String(r.id)}>
                      <td><strong>{String(r.name)}</strong><div className="muted" style={{ fontSize: 12 }}>/{String(r.slug)}</div></td>
                      <td>{String(r.kind)}</td>
                      <td>
                        {typeof accent === 'string' ? (
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                            <span style={{ width: 14, height: 14, borderRadius: 4, background: accent, border: '1px solid var(--line)' }} />
                            {accent}
                          </span>
                        ) : '—'}
                      </td>
                      <td><Switch checked={r.active !== false} disabled={busy} onChange={(on) => void toggleActive(r, on)} aria-label={`active ${String(r.slug)}`} /></td>
                      <td>
                        <button type="button" className="btn btn-ghost btn-sm" onClick={() => edit(r)}>
                          <IconPencil size={14} /><span>แก้ไข</span>
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </>
  );
}

/* ───────────────────────── Wrapped / share settings ───────────────────────── */

type WrappedDraft = {
  identity_cards_enabled: boolean;
  reading_wrapped_enabled: boolean;
  share_links_enabled: boolean;
  min_chapters_for_label: string;
  min_chapters_for_wrapped: string;
  label_window_months: string;
  default_label_name: string;
};

function WrappedTab() {
  const [draft, setDraft] = useState<WrappedDraft | null>(null);
  const [updatedAt, setUpdatedAt] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const apply = useCallback((res: Rec) => {
    const s = rec(res.settings);
    setDraft({
      identity_cards_enabled: res.identity_cards_enabled === true,
      reading_wrapped_enabled: res.reading_wrapped_enabled === true,
      share_links_enabled: s.share_links_enabled === true,
      min_chapters_for_label: String(s.min_chapters_for_label ?? ''),
      min_chapters_for_wrapped: String(s.min_chapters_for_wrapped ?? ''),
      label_window_months: String(s.label_window_months ?? ''),
      default_label_name: String(s.default_label_name ?? ''),
    });
    setUpdatedAt(s.updated_at ? String(s.updated_at) : null);
  }, []);

  const load = useCallback(async () => {
    if (!api.adminWrappedSettings) return;
    try {
      apply(await api.adminWrappedSettings(null));
    } catch (err) {
      toast.error(errMessage(err));
    }
  }, [apply]);
  useEffect(() => { void load(); }, [load]);

  async function save() {
    if (!api.adminWrappedSettings || !draft) return;
    const nums = {
      min_chapters_for_label: Number(draft.min_chapters_for_label),
      min_chapters_for_wrapped: Number(draft.min_chapters_for_wrapped),
      label_window_months: Number(draft.label_window_months),
    };
    const ranges: Record<string, [number, number]> = {
      min_chapters_for_label: [1, 1000],
      min_chapters_for_wrapped: [1, 1000],
      label_window_months: [1, 12],
    };
    for (const [k, v] of Object.entries(nums)) {
      const [lo, hi] = ranges[k];
      if (!Number.isInteger(v) || v < lo || v > hi) { toast.error(`${k} ต้องเป็นจำนวนเต็ม ${lo}–${hi}`); return; }
    }
    if (!draft.default_label_name.trim()) { toast.error('กรอกชื่อ Label เริ่มต้น'); return; }
    setBusy(true);
    try {
      apply(await api.adminWrappedSettings({
        identity_cards_enabled: draft.identity_cards_enabled,
        reading_wrapped_enabled: draft.reading_wrapped_enabled,
        share_links_enabled: draft.share_links_enabled,
        ...nums,
        default_label_name: draft.default_label_name.trim(),
      }));
      toast.ok('บันทึกการตั้งค่าแล้ว');
    } catch (err) {
      toast.error(errMessage(err));
    } finally {
      setBusy(false);
    }
  }

  if (!draft) return <div className="card pad muted">กำลังโหลด...</div>;

  return (
    <div className="card pad">
      <div className="admin-section-head">
        <h2>Wrapped / Share Settings</h2>
        {updatedAt ? <span className="muted" style={{ fontSize: 12 }}>อัปเดตล่าสุด {new Date(updatedAt).toLocaleString('th-TH', { timeZone: 'Asia/Bangkok' })}</span> : null}
      </div>
      <p className="muted" style={{ fontSize: 13 }}>
        ค่าเริ่มต้นปิดทั้งหมด · เฉพาะ superadmin เท่านั้นที่แก้ไขได้ · การปิดการแชร์จะทำให้ลิงก์สาธารณะทุกลิงก์เปิดไม่ได้ทันที
      </p>
      <div className="field collection-switch-row">
        <span>เปิด Identity Cards</span>
        <Switch checked={draft.identity_cards_enabled} onChange={(on) => setDraft({ ...draft, identity_cards_enabled: on })} aria-label="identity cards" />
      </div>
      <div className="field collection-switch-row">
        <span>เปิด Reading Wrapped / Creator Summary</span>
        <Switch checked={draft.reading_wrapped_enabled} onChange={(on) => setDraft({ ...draft, reading_wrapped_enabled: on })} aria-label="wrapped" />
      </div>
      <div className="field collection-switch-row">
        <span>อนุญาตลิงก์แชร์สาธารณะ</span>
        <Switch checked={draft.share_links_enabled} onChange={(on) => setDraft({ ...draft, share_links_enabled: on })} aria-label="share links" />
      </div>
      <label className="field"><span>ตอนขั้นต่ำเพื่อสร้าง Identity Label</span>
        <TextInput type="number" min={1} max={1000} step={1} value={draft.min_chapters_for_label} onChange={(e) => setDraft({ ...draft, min_chapters_for_label: e.target.value })} />
      </label>
      <label className="field"><span>ตอนขั้นต่ำเพื่อสร้าง Wrapped รายปี</span>
        <TextInput type="number" min={1} max={1000} step={1} value={draft.min_chapters_for_wrapped} onChange={(e) => setDraft({ ...draft, min_chapters_for_wrapped: e.target.value })} />
      </label>
      <label className="field"><span>ช่วงเวลาคำนวณ Label (เดือน)</span>
        <TextInput type="number" min={1} max={12} step={1} value={draft.label_window_months} onChange={(e) => setDraft({ ...draft, label_window_months: e.target.value })} />
      </label>
      <label className="field"><span>ชื่อ Label เริ่มต้น</span>
        <TextInput value={draft.default_label_name} onChange={(e) => setDraft({ ...draft, default_label_name: e.target.value })} />
      </label>
      <div className="collection-actions" style={{ justifyContent: 'flex-start' }}>
        <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void save()}>
          <IconSave size={16} /><span>{busy ? 'กำลังบันทึก…' : 'บันทึกการตั้งค่า'}</span>
        </button>
        <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => void load()}>
          <IconRefresh size={16} /><span>โหลดค่าล่าสุด</span>
        </button>
      </div>
    </div>
  );
}

/* ───────────────────────── Page ───────────────────────── */

export function AdminIdentityPage() {
  const [tab, setTab] = useState<Tab>('rules');

  return (
    <div className="pad">
      <div className="admin-section-head">
        <div>
          <h1>Identity &amp; Wrapped</h1>
          <p className="muted">
            Identity Card / Reading Wrapped ไม่ใช่ Level · ไม่มี Battle Pass / XP · ไม่เปิดเผยข้อมูลการเงินของผู้ใช้
          </p>
          <Badge kind="note">Phase 5</Badge>
        </div>
        <Link to="/admin/collection" className="btn btn-ghost">กลับ Collection</Link>
      </div>

      <div className="pill-menu" style={{ marginBottom: 16 }}>
        {TABS.map((row) => (
          <button
            key={row.id}
            type="button"
            className={`pill${tab === row.id ? ' active' : ''}`}
            onClick={() => setTab(row.id)}
          >
            {row.label}
          </button>
        ))}
      </div>

      <div style={{ display: 'grid', gap: 16 }}>
        {tab === 'rules' ? <RulesTab /> : null}
        {tab === 'templates' ? <TemplatesTab /> : null}
        {tab === 'wrapped' ? <WrappedTab /> : null}
      </div>
    </div>
  );
}
