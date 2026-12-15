import { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../../lib/supabase';
import type { HeroBanner } from '../../lib/types';
import { Switch } from '../../components/Switch';
import { SearchInput, TextInput } from '../../components/TextInput';

import { AdminEditButton } from '../../components/AdminEditButton';
import { AdminModal, AdminPageHeader } from '../../components/AdminModal';
import { Badge } from '../../components/Badge';
import { useSiteAsset } from '../../context/SiteAssetsContext';
import { ADULT_ENABLE_HREF } from '../../lib/heroBanner';
import { optimizeImageFile } from '../../lib/optimizeImage';
import { notifyError } from '../../lib/errors';

export function AdminBannersPage() {
  const heroFallback = useSiteAsset('hero_fallback');
  const emptyForm = {
    id: undefined as string | undefined,
    title: '',
    alt: '',
    image_url: heroFallback,
    href: '/discover',
    badge: '',
    cta_label: '',
    sort_order: 1,
    active: true,
  };
  const fileRef = useRef<HTMLInputElement>(null);
  const [rows, setRows] = useState<HeroBanner[]>([]);
  const [form, setForm] = useState(emptyForm);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [q, setQ] = useState('');

  async function reload() {
    const list = await api.listBanners(false);
    setRows(list);
  }

  useEffect(() => {
    reload().catch(() => undefined);
  }, []);

  const filtered = useMemo(() => {
    const qq = q.trim().toLowerCase();
    if (!qq) return rows;
    return rows.filter(
      (r) =>
        r.title.toLowerCase().includes(qq)
        || r.href.toLowerCase().includes(qq)
        || r.alt.toLowerCase().includes(qq)
        || (r.badge || '').toLowerCase().includes(qq)
        || (r.cta_label || '').toLowerCase().includes(qq),
    );
  }, [rows, q]);

  function openCreate() {
    setForm({
      ...emptyForm,
      sort_order: (rows.at(-1)?.sort_order ?? 0) + 1,
      image_url: heroFallback,
    });
    setOpen(true);
  }

  function openEdit(row: HeroBanner) {
    setForm({
      id: row.id,
      title: row.title,
      alt: row.alt,
      image_url: row.image_url,
      href: row.href,
      badge: row.badge || '',
      cta_label: row.cta_label || '',
      sort_order: row.sort_order,
      active: row.active,
    });
    setOpen(true);
  }

  function closeModal() {
    setOpen(false);
    setForm(emptyForm);
  }

  async function onPickImage(file: File | undefined) {
    if (!file) return;
    try {
      const out = await optimizeImageFile(file, {
        maxEdge: 1920,
        maxBytes: 1_200_000,
        quality: 0.82,
      });
      setForm((f) => ({ ...f, image_url: out.dataUrl }));
    } catch (err) {
      notifyError(err);
    }
  }

  async function onSave(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await api.upsertBanner({
        id: form.id,
        title: form.title,
        alt: form.alt,
        image_url: form.image_url,
        href: form.href || '/discover',
        badge: form.badge,
        cta_label: form.cta_label,
        sort_order: Number(form.sort_order) || 0,
        active: form.active,
      });
      closeModal();
      await reload();
    } catch (err) {
      notifyError(err);
    } finally {
      setBusy(false);
    }
  }

  async function onDelete(id: string) {
    if (!window.confirm('ลบแบนเนอร์นี้?')) return;
    setBusy(true);
    try {
      await api.deleteBanner(id);
      if (form.id === id) closeModal();
      await reload();
    } catch (err) {
      notifyError(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="admin-page">
      <AdminPageHeader
        title="แบนเนอร์หน้าแรก"
        desc="รูปแบนเนอร์ + ข้อความบนภาพ (ว่าง = ไม่แสดง) · ลิงก์ · เรียงลำดับ / เปิด-ปิด"
        action={
          <button type="button" className="btn btn-primary" onClick={openCreate}>
            + เพิ่มแบนเนอร์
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
          placeholder="ค้นหาแบนเนอร์..."
          aria-label="ค้นหาแบนเนอร์"
        />
        <span className="muted" style={{ fontSize: 12 }}>{filtered.length} รายการ</span>
      </div>

      <div className="card admin-table-card">
        <table className="admin-table">
          <thead>
            <tr>
              <th>รูป</th>
              <th>ชื่อ</th>
              <th>ลิงก์</th>
              <th>ลำดับ</th>
              <th>สถานะ</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {filtered.map((r) => (
              <tr key={r.id}>
                <td>
                  <img className="admin-banner-thumb" src={r.image_url} alt="" width={96} height={32} />
                </td>
                <td style={{ fontWeight: 600 }}>{r.title || r.badge || r.cta_label || '— รูปอย่างเดียว —'}</td>
                <td className="muted">{r.href}</td>
                <td>{r.sort_order}</td>
                <td>
                  <Badge kind={r.active ? 'ok' : 'note'}>{r.active ? 'เปิด' : 'ปิด'}</Badge>
                </td>
                <td style={{ whiteSpace: 'nowrap' }}>
                  <AdminEditButton onClick={() => openEdit(r)} aria-label="แก้ไขแบนเนอร์" />
                  <button type="button" className="btn btn-danger btn-sm" onClick={() => onDelete(r.id)}>ลบ</button>
                </td>
              </tr>
            ))}
            {filtered.length === 0 && (
              <tr>
                <td colSpan={6} className="muted" style={{ padding: 20 }}>ยังไม่มีแบนเนอร์</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <AdminModal open={open} title={form.id ? 'แก้ไขแบนเนอร์' : 'เพิ่มแบนเนอร์'} onClose={closeModal}>
        <form onSubmit={onSave}>
          <div className="field">
            <label htmlFor="banner-badge">แท็กบนแบนเนอร์</label>
            <TextInput
              id="banner-badge"
              value={form.badge}
              onChange={(e) => setForm((f) => ({ ...f, badge: e.target.value }))}
              maxLength={40}
              placeholder="เช่น โปรโมท / ใหม่ — ว่าง = ไม่แสดง"
              aria-label="แท็กบนแบนเนอร์"
            />
          </div>
          <div className="field">
            <label htmlFor="banner-title">หัวข้อบนแบนเนอร์</label>
            <TextInput
              id="banner-title"
              value={form.title}
              onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
              maxLength={80}
              placeholder="ว่าง = ไม่แสดงหัวข้อ"
              aria-label="หัวข้อบนแบนเนอร์"
            />
          </div>
          <div className="field">
            <label htmlFor="banner-alt">คำโปรยบนแบนเนอร์</label>
            <TextInput
              id="banner-alt"
              value={form.alt}
              onChange={(e) => setForm((f) => ({ ...f, alt: e.target.value }))}
              maxLength={160}
              placeholder="ว่าง = ไม่แสดงคำโปรย"
              aria-label="คำโปรยบนแบนเนอร์"
            />
          </div>
          <div className="field">
            <label htmlFor="banner-cta">ข้อความปุ่ม</label>
            <TextInput
              id="banner-cta"
              value={form.cta_label}
              onChange={(e) => setForm((f) => ({ ...f, cta_label: e.target.value }))}
              maxLength={40}
              placeholder="เช่น เริ่มอ่านเลย — ว่าง = ไม่แสดงปุ่ม"
              aria-label="ข้อความปุ่ม"
            />
          </div>
          <div className="field">
            <label htmlFor="banner-href">ลิงก์เมื่อคลิก</label>
            <TextInput
              id="banner-href"
              value={form.href}
              onChange={(e) => setForm((f) => ({ ...f, href: e.target.value }))}
              placeholder={`/discover หรือ /works/slug หรือ ${ADULT_ENABLE_HREF}`}
              required
              aria-label="ลิงก์เมื่อคลิก"
            />
            <p className="hint" style={{ marginTop: 6 }}>
              พิเศษ: <code>{ADULT_ENABLE_HREF}</code> = กดแล้วเปิดโซน 18+ (คนทั่วไปถูกพาไปล็อกอินก่อน · สวิตช์ 18+ ในเมนูยังใช้ปิด/เปิดได้ตามปกติ)
            </p>
            <div style={{ marginTop: 8 }}>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => setForm((f) => ({ ...f, href: ADULT_ENABLE_HREF }))}
              >
                ใส่ลิงก์เปิดโซน 18+
              </button>
            </div>
          </div>
          <div className="field">
            <label htmlFor="banner-order">ลำดับ</label>
            <TextInput
              id="banner-order"
              type="number"
              value={String(form.sort_order)}
              onChange={(e) => setForm((f) => ({ ...f, sort_order: Number(e.target.value) }))}
              aria-label="ลำดับแบนเนอร์"
            />
          </div>
          <div className="field">
            <label>รูปแบนเนอร์</label>
            <div className="admin-banner-preview">
              {form.image_url ? (
                <img src={form.image_url} alt="" />
              ) : (
                <span className="muted">ยังไม่มีรูป</span>
              )}
            </div>
            <p className="hint" style={{ marginTop: 6 }}>
              รับ JPEG / PNG / WebP / GIF · ระบบจะแปลงเก็บไฟล์เล็กสุด (WebP/JPEG) · GIF/WebP เคลื่อนไหวเก็บแอนิเมชันไว้
            </p>
            <div style={{ display: 'flex', gap: 8, marginTop: 8, flexWrap: 'wrap' }}>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => fileRef.current?.click()}>
                อัปโหลดรูป
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => setForm((f) => ({ ...f, image_url: heroFallback }))}
              >
                ใช้รูปเริ่มต้น
              </button>
            </div>
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              hidden
              onChange={(e) => {
                void onPickImage(e.target.files?.[0]);
                e.target.value = '';
              }}
            />
          </div>
          <div className="row" style={{ gap: 10, alignItems: 'center' }}>
            <Switch
              checked={form.active}
              onChange={(on) => setForm((f) => ({ ...f, active: on }))}
              aria-label="แสดงบนหน้าแรก"
              className="ui-switch-sm"
            />
            <span style={{ fontSize: 13 }}>แสดงบนหน้าแรก</span>
          </div>
          <div style={{ display: 'flex', gap: 8, marginTop: 14 }}>
            <button type="submit" className="btn btn-primary" disabled={busy} style={{ flex: 1 }}>
              {busy ? 'กำลังบันทึก…' : 'บันทึก'}
            </button>
            <button type="button" className="btn btn-ghost" onClick={closeModal} style={{ flex: 1 }}>ยกเลิก</button>
          </div>
        </form>
      </AdminModal>
    </div>
  );
}
