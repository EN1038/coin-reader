import { useEffect, useMemo, useState } from 'react';
import { api } from '../../lib/supabase';
import type { WorkType } from '../../lib/types';
import { AdminEditButton } from '../../components/AdminEditButton';
import { Switch } from '../../components/Switch';
import { SearchInput, TextInput } from '../../components/TextInput';
import { errMessage } from '../../context/AppContext';
import { AdminModal, AdminPageHeader } from '../../components/AdminModal';
import { PillMenu } from '../../components/PillMenu';
import { Badge } from '../../components/Badge';
import { toast } from '../../components/Toast';

const emptyForm = {
  id: undefined as string | undefined,
  name: '',
  slug: '',
  maps_to_kind: '' as '' | 'novel' | 'manga',
  sort_order: 10,
  active: true,
};

export function AdminWorkTypesPage() {
  const [rows, setRows] = useState<WorkType[]>([]);
  const [form, setForm] = useState(emptyForm);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [q, setQ] = useState('');

  async function reload() {
    setRows(await api.listWorkTypes(false));
  }

  useEffect(() => {
    reload().catch(() => undefined);
  }, []);

  const filtered = useMemo(() => {
    const qq = q.trim().toLowerCase();
    if (!qq) return rows;
    return rows.filter((r) => r.name.toLowerCase().includes(qq) || r.slug.includes(qq));
  }, [rows, q]);

  function openCreate() {
    setForm({ ...emptyForm, sort_order: (rows.at(-1)?.sort_order ?? 0) + 1 });
    setOpen(true);
  }

  function openEdit(row: WorkType) {
    setForm({
      id: row.id,
      name: row.name,
      slug: row.slug,
      maps_to_kind: row.maps_to_kind ?? '',
      sort_order: row.sort_order,
      active: row.active,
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
      await api.upsertWorkType({
        id: form.id,
        name: form.name,
        slug: form.slug || form.name,
        maps_to_kind: form.maps_to_kind || null,
        sort_order: Number(form.sort_order) || 0,
        active: form.active,
      });
      closeModal();
      await reload();
    } catch (err) {
      toast.error(errMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function onDelete(id: string) {
    if (!window.confirm('ลบประเภทผลงานนี้?')) return;
    setBusy(true);
    try {
      await api.deleteWorkType(id);
      if (form.id === id) closeModal();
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
        title="ประเภทผลงาน"
        desc="ตัวเลือกในใบสมัคร Creator · ขณะนี้เปิดรับคอมิกเป็นหลัก"
        action={
          <button type="button" className="btn btn-primary" onClick={openCreate}>
            + สร้างประเภท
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
          placeholder="ค้นหาประเภท..."
          aria-label="ค้นหาประเภทผลงาน"
        />
        <span className="muted" style={{ fontSize: 12 }}>{filtered.length} รายการ</span>
      </div>

      <div className="card admin-table-card">
        <table className="admin-table">
          <thead>
            <tr>
              <th>ชื่อ</th>
              <th>Slug</th>
              <th>ผูก kind</th>
              <th>ลำดับ</th>
              <th>สถานะ</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {filtered.map((r) => (
              <tr key={r.id}>
                <td style={{ fontWeight: 600 }}>{r.name}</td>
                <td className="muted">{r.slug}</td>
                <td className="muted">{r.maps_to_kind || '—'}</td>
                <td>{r.sort_order}</td>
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
                <td colSpan={6} className="muted" style={{ padding: 20 }}>ยังไม่มีประเภทผลงาน</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <AdminModal open={open} title={form.id ? 'แก้ไขประเภท' : 'สร้างประเภทผลงาน'} onClose={closeModal}>
        <form className="admin-modal-form" onSubmit={(e) => { void onSave(e); }}>
          <label className="field">
            <span>ชื่อที่แสดง</span>
            <TextInput
              required
              value={form.name}
              onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
              aria-label="ชื่อประเภท"
            />
          </label>
          <label className="field">
            <span>Slug</span>
            <TextInput
              required
              value={form.slug}
              placeholder="เช่น novel"
              onChange={(e) => setForm((f) => ({ ...f, slug: e.target.value }))}
              aria-label="slug ประเภท"
            />
          </label>
          <div className="field">
            <span>ผูกกับชนิดเนื้อหา (ถ้ามี)</span>
            <PillMenu
              value={form.maps_to_kind}
              options={[
                { value: '', label: 'ไม่ผูก' },
                { value: 'novel', label: 'novel' },
                { value: 'manga', label: 'manga' },
              ]}
              onChange={(v) => setForm((f) => ({ ...f, maps_to_kind: v as '' | 'novel' | 'manga' }))}
              ariaLabel="ผูก kind"
            />
          </div>
          <div className="admin-modal-row">
            <label className="field" style={{ flex: 1 }}>
              <span>ลำดับ</span>
              <TextInput
                type="number"
                value={String(form.sort_order)}
                onChange={(e) => setForm((f) => ({ ...f, sort_order: Number(e.target.value) }))}
                aria-label="ลำดับประเภท"
              />
            </label>
            <div className="row" style={{ gap: 8, alignItems: 'center' }}>
              <Switch
                checked={form.active}
                onChange={(on) => setForm((f) => ({ ...f, active: on }))}
                aria-label="เปิดใช้งานประเภท"
                className="ui-switch-sm"
              />
              <span style={{ fontSize: 13 }}>เปิดใช้งาน</span>
            </div>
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
