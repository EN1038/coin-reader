import { useEffect, useMemo, useState } from 'react';
import { api } from '../../lib/supabase';
import type { Category, CategoryIconKey } from '../../lib/types';
import { CategoryIcon } from '../../components/icons';
import { Switch } from '../../components/Switch';
import { SearchInput, TextInput } from '../../components/TextInput';
import { errMessage } from '../../context/AppContext';
import { mockDb } from '../../lib/mock/store';
import { isMockMode } from '../../lib/supabase';
import { useApp } from '../../context/AppContext';
import { AdminEditButton } from '../../components/AdminEditButton';
import { AdminModal, AdminPageHeader } from '../../components/AdminModal';
import { PillMenu } from '../../components/PillMenu';
import { Badge } from '../../components/Badge';
import { toast } from '../../components/Toast';

const ICON_OPTIONS: { value: CategoryIconKey; label: string }[] = [
  { value: 'book', label: 'หนังสือ' },
  { value: 'zap', label: 'แอ็กชัน' },
  { value: 'sparkles', label: 'แฟนตาซี' },
  { value: 'heart', label: 'โรแมนติก' },
  { value: 'ghost', label: 'สยองขวัญ' },
  { value: 'masks', label: 'ดราม่า' },
  { value: 'rocket', label: 'ไซไฟ' },
  { value: 'search', label: 'ลึกลับ' },
];

const emptyForm = {
  id: undefined as string | undefined,
  name: '',
  slug: '',
  icon_key: 'book' as CategoryIconKey,
  sort_order: 10,
  active: true,
  requires_adult: false,
};

export function AdminCategoriesPage() {
  const { isMock } = useApp();
  const useMock = isMock || isMockMode;
  const [rows, setRows] = useState<Category[]>([]);
  const [form, setForm] = useState(emptyForm);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [q, setQ] = useState('');
  const [workCounts, setWorkCounts] = useState<Map<string, number>>(new Map());

  async function reload() {
    const list = await api.listCategories(false);
    setRows(list);
    if (api.adminCategoryWorkCounts) {
      try {
        const counts = await api.adminCategoryWorkCounts();
        setWorkCounts(new Map(Object.entries(counts)));
      } catch {
        // fall through to mock-local count below
        if (useMock) {
          const map = new Map<string, number>();
          for (const w of mockDb.getState().writerWorks) {
            for (const id of w.category_ids ?? []) {
              map.set(id, (map.get(id) ?? 0) + 1);
            }
            if (!w.category_ids?.length && w.category) {
              const cat = list.find((c) => c.name === w.category || c.name.includes(w.category));
              if (cat) map.set(cat.id, (map.get(cat.id) ?? 0) + 1);
            }
          }
          setWorkCounts(map);
        } else {
          setWorkCounts(new Map());
        }
      }
    } else if (useMock) {
      const map = new Map<string, number>();
      for (const w of mockDb.getState().writerWorks) {
        for (const id of w.category_ids ?? []) {
          map.set(id, (map.get(id) ?? 0) + 1);
        }
        if (!w.category_ids?.length && w.category) {
          const cat = list.find((c) => c.name === w.category || c.name.includes(w.category));
          if (cat) map.set(cat.id, (map.get(cat.id) ?? 0) + 1);
        }
      }
      setWorkCounts(map);
    } else {
      setWorkCounts(new Map());
    }
  }

  useEffect(() => {
    reload().catch(() => undefined);
  }, [useMock]);

  const filtered = useMemo(() => {
    const qq = q.trim().toLowerCase();
    if (!qq) return rows;
    return rows.filter((r) => r.name.toLowerCase().includes(qq) || r.slug.includes(qq));
  }, [rows, q]);

  function openCreate() {
    setForm({ ...emptyForm, sort_order: (rows.at(-1)?.sort_order ?? 0) + 1 });
    setOpen(true);
  }

  function openEdit(row: Category) {
    setForm({
      id: row.id,
      name: row.name,
      slug: row.slug,
      icon_key: row.icon_key,
      sort_order: row.sort_order,
      active: row.active,
      requires_adult: Boolean(row.requires_adult),
    });
    setOpen(true);
  }

  function closeModal() {
    setOpen(false);
    setForm(emptyForm);
  }

  async function onSave(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await api.upsertCategory({
        id: form.id,
        name: form.name,
        slug: form.slug || form.name,
        icon_key: form.icon_key,
        sort_order: Number(form.sort_order) || 0,
        active: form.active,
        requires_adult: form.requires_adult,
      });
      closeModal();
      toast.ok('บันทึกหมวดแล้ว');
      await reload();
    } catch (err) {
      toast.error(errMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function onDelete(id: string) {
    if (!window.confirm('ลบหมวดหมู่นี้? เรื่องที่ใช้ยังอยู่ แต่ชิปหน้าแรกจะหาย')) return;
    setBusy(true);
    try {
      await api.deleteCategory(id);
      if (form.id === id) closeModal();
      toast.ok('ลบหมวดแล้ว');
      await reload();
    } catch (err) {
      toast.error(errMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function toggleAdult(row: Category) {
    setBusy(true);
    try {
      await api.upsertCategory({
        id: row.id,
        name: row.name,
        slug: row.slug,
        icon_key: row.icon_key,
        sort_order: row.sort_order,
        active: row.active,
        requires_adult: !row.requires_adult,
      });
      toast.ok(!row.requires_adult ? `เปิด ${row.name} สำหรับ 18+` : `ยกเลิก 18+ ของ ${row.name}`);
      await reload();
    } catch (err) {
      toast.error(errMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="admin-page">
      <AdminPageHeader
        title="หมวดหมู่"
        desc="จัดการหมวดที่แสดงให้ผู้อ่าน · ติ๊ก 18+ เพื่อโชว์เฉพาะคนที่ยืนยันอายุตอนสมัคร"
        action={
          <button type="button" className="btn btn-primary" onClick={openCreate}>
            + สร้างหมวด
          </button>
        }
      />

      <div className="admin-toolbar">
        <SearchInput
          variant="pill"
          size="sm"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onClear={() => setQ('')}
          placeholder="ค้นหาหมวดหมู่..."
          aria-label="ค้นหาหมวดหมู่"
        />
        <span className="muted" style={{ fontSize: 12 }}>
          {filtered.length} หมวด · 18+ {rows.filter((r) => r.requires_adult).length} หมวด
        </span>
      </div>

      <div className="card admin-table-card">
        <table className="admin-table">
          <thead>
            <tr>
              <th>ไอคอน</th>
              <th>ชื่อ</th>
              <th>Slug</th>
              <th>ลำดับ</th>
              <th>เรื่อง</th>
              <th>18+</th>
              <th>สถานะ</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {filtered.map((r) => (
              <tr key={r.id}>
                <td><CategoryIcon name={r.icon_key} size={18} /></td>
                <td style={{ fontWeight: 600 }}>{r.name}</td>
                <td className="muted">{r.slug}</td>
                <td>{r.sort_order}</td>
                <td>{workCounts.get(r.id) ?? 0}</td>
                <td>
                  <div className="row" style={{ gap: 8, alignItems: 'center' }}>
                    <Switch
                      checked={Boolean(r.requires_adult)}
                      disabled={busy}
                      onChange={() => { void toggleAdult(r); }}
                      aria-label={`หมวด ${r.name} สำหรับ 18+`}
                      className="ui-switch-sm"
                    />
                    <span className="muted" style={{ fontSize: 12 }}>{r.requires_adult ? 'ใช่' : 'ไม่'}</span>
                  </div>
                </td>
                <td>
                  <Badge kind={r.active ? 'ok' : 'note'}>{r.active ? 'เปิด' : 'ปิด'}</Badge>
                </td>
                <td style={{ whiteSpace: 'nowrap' }}>
                  <AdminEditButton onClick={() => openEdit(r)} aria-label={`แก้ไข ${r.name}`} />
                  <button type="button" className="btn btn-danger btn-sm" onClick={() => { void onDelete(r.id); }}>ลบ</button>
                </td>
              </tr>
            ))}
            {!filtered.length && (
              <tr>
                <td colSpan={8} className="muted" style={{ padding: 20 }}>ไม่พบหมวดหมู่</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <AdminModal open={open} title={form.id ? 'แก้ไขหมวดหมู่' : 'สร้างหมวดหมู่'} onClose={closeModal}>
        <form className="admin-modal-form" onSubmit={(e) => { void onSave(e); }}>
          <label className="field">
            <span>ชื่อที่แสดง</span>
            <TextInput
              required
              value={form.name}
              onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
              aria-label="ชื่อหมวดหมู่"
            />
          </label>
          <label className="field">
            <span>Slug</span>
            <TextInput
              required
              value={form.slug}
              placeholder="เช่น romance"
              onChange={(e) => setForm((f) => ({ ...f, slug: e.target.value }))}
              aria-label="slug หมวดหมู่"
            />
          </label>
          <div className="field">
            <span>ไอคอน</span>
            <PillMenu
              value={form.icon_key}
              options={ICON_OPTIONS.map((o) => ({
                value: o.value,
                label: o.label,
                icon: <CategoryIcon name={o.value} size={15} />,
              }))}
              onChange={(v) => setForm((f) => ({ ...f, icon_key: v }))}
              ariaLabel="เลือกไอคอน"
            />
          </div>
          <div className="admin-modal-row">
            <label className="field" style={{ flex: 1 }}>
              <span>ลำดับ</span>
              <TextInput
                type="number"
                value={String(form.sort_order)}
                onChange={(e) => setForm((f) => ({ ...f, sort_order: Number(e.target.value) }))}
                aria-label="ลำดับหมวดหมู่"
              />
            </label>
            <div className="row" style={{ gap: 8, alignItems: 'center' }}>
              <Switch
                checked={form.active}
                onChange={(on) => setForm((f) => ({ ...f, active: on }))}
                aria-label="เปิดใช้งานหมวด"
                className="ui-switch-sm"
              />
              <span style={{ fontSize: 13 }}>เปิดใช้งาน</span>
            </div>
            <span className="admin-cat-preview" title="ตัวอย่างไอคอน">
              <CategoryIcon name={form.icon_key} size={22} />
            </span>
          </div>
          <div className="row" style={{ gap: 10, alignItems: 'center', marginBottom: 12 }}>
            <Switch
              checked={form.requires_adult}
              onChange={(on) => setForm((f) => ({ ...f, requires_adult: on }))}
              aria-label="หมวดสำหรับผู้อ่าน 18+"
              className="ui-switch-sm"
            />
            <span style={{ fontSize: 13 }}>แสดงเฉพาะผู้อ่านที่ยืนยันอายุ 18+ ตอนสมัคร</span>
          </div>
          <div className="admin-modal-actions">
            <button type="button" className="btn btn-ghost" onClick={closeModal}>ยกเลิก</button>
            <button type="submit" className="btn btn-primary" disabled={busy}>
              {busy ? 'กำลังบันทึก…' : 'บันทึก'}
            </button>
          </div>
        </form>
      </AdminModal>
    </div>
  );
}
