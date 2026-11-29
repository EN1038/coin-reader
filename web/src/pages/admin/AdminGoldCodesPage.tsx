import { useEffect, useMemo, useState } from 'react';
import { AdminEditButton } from '../../components/AdminEditButton';
import { AdminModal, AdminPageHeader } from '../../components/AdminModal';
import { Badge } from '../../components/Badge';
import { MockBanner } from '../../components/MockBanner';
import { TextArea, TextInput } from '../../components/TextInput';
import { IconPlus } from '../../components/icons';
import { useApp, errMessage } from '../../context/AppContext';
import type { GoldPromoCodeRow } from '../../lib/api';
import { api, isMockMode } from '../../lib/supabase';
import { toast } from '../../components/Toast';

function parseEmails(raw: string): string[] {
  return [...new Set(
    raw
      .split(/[\n,;]+/)
      .map((e) => e.trim().toLowerCase())
      .filter(Boolean),
  )];
}

const emptyForm = () => ({
  code: '',
  label: '',
  goldPer: 4,
  totalLimit: 100,
  maxUsers: '',
  allowedEmailsText: '',
  editing: false,
});

export function AdminGoldCodesPage() {
  const { isMock } = useApp();
  const [rows, setRows] = useState<GoldPromoCodeRow[]>([]);
  const [form, setForm] = useState(emptyForm);
  const [modalOpen, setModalOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  const maxUsersNum = form.maxUsers.trim() === ''
    ? null
    : Math.max(1, Math.floor(Number(form.maxUsers) || 0));
  const allowedEmails = useMemo(
    () => parseEmails(form.allowedEmailsText),
    [form.allowedEmailsText],
  );

  const previewMax = useMemo(() => {
    if (form.goldPer < 0.01) return 0;
    const pool = Math.floor(form.totalLimit / form.goldPer);
    if (maxUsersNum == null) return pool;
    return Math.min(pool, maxUsersNum);
  }, [form.goldPer, form.totalLimit, maxUsersNum]);

  async function load() {
    if (!api.adminListGoldPromoCodes) {
      toast.error('API โค้ดแจก Gold ยังไม่พร้อม');
      return;
    }
    try {
      setRows(await api.adminListGoldPromoCodes());
    } catch (e) {
      toast.error(errMessage(e));
    }
  }

  useEffect(() => {
    void load();
  }, []);

  function openCreate() {
    setForm(emptyForm());
    setModalOpen(true);
  }

  function openEdit(row: GoldPromoCodeRow) {
    setForm({
      code: row.code,
      label: row.label || '',
      goldPer: row.gold_per_redeem,
      totalLimit: row.total_gold_limit,
      maxUsers: row.max_users == null ? '' : String(row.max_users),
      allowedEmailsText: (row.allowed_emails ?? []).join('\n'),
      editing: true,
    });
    setModalOpen(true);
  }

  function closeModal() {
    setModalOpen(false);
    setForm(emptyForm());
  }

  async function save() {
    if (!api.adminUpsertGoldPromoCode) return;
    const c = form.code.trim().toUpperCase();
    if (!c) {
      toast.error('กรอกชื่อโค้ด');
      return;
    }
    if (form.goldPer < 0.01) {
      toast.error('ยอด Gold ต่อคนต้องอย่างน้อย 0.01');
      return;
    }
    if (form.totalLimit < form.goldPer) {
      toast.error('ลิมิตรวมต้องไม่น้อยกว่ายอดต่อคน');
      return;
    }
    if (form.maxUsers.trim() !== '' && !(maxUsersNum != null && maxUsersNum >= 1)) {
      toast.error('จำนวนคนใช้ได้อย่างน้อย 1 หรือเว้นว่าง');
      return;
    }
    setBusy(true);
    try {
      const saved = await api.adminUpsertGoldPromoCode({
        code: c,
        label: form.label.trim() || c,
        gold_per_redeem: form.goldPer,
        total_gold_limit: form.totalLimit,
        active: true,
        max_users: maxUsersNum,
        allowed_emails: allowedEmails,
      });
      const who = (saved.allowed_emails?.length ?? 0) > 0
        ? ` · จำกัด ${saved.allowed_emails!.length} อีเมล`
        : ' · ทุกคนใช้ได้';
      toast.ok(
        `บันทึก ${saved.code} · คนละ ${saved.gold_per_redeem} G · สูงสุด ≈ ${saved.max_redeems} คน${who}`,
      );
      closeModal();
      await load();
    } catch (e) {
      toast.error(errMessage(e));
    } finally {
      setBusy(false);
    }
  }

  async function toggleActive(row: GoldPromoCodeRow) {
    if (!api.adminUpsertGoldPromoCode) return;
    try {
      await api.adminUpsertGoldPromoCode({
        code: row.code,
        label: row.label,
        gold_per_redeem: row.gold_per_redeem,
        total_gold_limit: row.total_gold_limit,
        active: !row.active,
        max_users: row.max_users ?? null,
        allowed_emails: row.allowed_emails ?? [],
      });
      toast.ok(row.active ? `ปิด ${row.code}` : `เปิด ${row.code}`);
      await load();
    } catch (e) {
      toast.error(errMessage(e));
    }
  }

  return (
    <div className="admin-page">
      <AdminPageHeader
        title="โค้ดแจก Gold"
        desc="สร้างโค้ด · กำหนดยอดต่อคน · จำนวนคน · อีเมลที่ใช้ได้ · คนละครั้งเดียว"
        action={(
          <button type="button" className="btn btn-primary" onClick={openCreate}>
            <IconPlus size={18} />
            <span>สร้างโค้ด</span>
          </button>
        )}
      />
      {(isMock || isMockMode) && (
        <MockBanner>โหมด mock มีตัวอย่าง GAYFORD (คนละ 4 · ลิมิต 100) · prod ใช้ตาราง gold_promo_codes</MockBanner>
      )}

      <div className="card admin-table-card" style={{ marginTop: 14 }}>
        <div className="row-between" style={{ marginBottom: 12 }}>
          <h3 style={{ margin: 0, fontSize: 15 }}>รายการโค้ด</h3>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => void load()}>รีเฟรช</button>
        </div>
        <table className="admin-table">
          <thead>
            <tr>
              <th>โค้ด</th>
              <th>ต่อคน</th>
              <th>ใช้ไป / ลิมิต</th>
              <th>จำนวนคน</th>
              <th>ผู้ใช้ได้</th>
              <th>สถานะ</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id || r.code}>
                <td>
                  <div style={{ fontWeight: 700 }}>{r.code}</div>
                  <div className="muted" style={{ fontSize: 11 }}>{r.label || '—'}</div>
                </td>
                <td>{r.gold_per_redeem.toLocaleString('th-TH', { maximumFractionDigits: 2 })} G</td>
                <td>
                  {r.gold_redeemed.toLocaleString('th-TH', { maximumFractionDigits: 2 })} /{' '}
                  {r.total_gold_limit.toLocaleString('th-TH', { maximumFractionDigits: 2 })} G
                </td>
                <td>
                  {r.redeem_count.toLocaleString()} / {r.max_redeems.toLocaleString()}
                  {r.max_users != null ? (
                    <div className="muted" style={{ fontSize: 11 }}>cap {r.max_users} คน</div>
                  ) : null}
                </td>
                <td>
                  {(r.allowed_emails?.length ?? 0) === 0 ? (
                    <span className="muted">ทุกคน</span>
                  ) : (
                    <span title={(r.allowed_emails ?? []).join(', ')}>
                      {r.allowed_emails!.length} อีเมล
                    </span>
                  )}
                </td>
                <td>
                  <Badge kind={r.active ? 'ok' : 'note'}>{r.active ? 'เปิด' : 'ปิด'}</Badge>
                </td>
                <td style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  <AdminEditButton onClick={() => openEdit(r)} aria-label={`แก้ไขโค้ด ${r.code}`} />
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => void toggleActive(r)}>
                    {r.active ? 'ปิด' : 'เปิด'}
                  </button>
                </td>
              </tr>
            ))}
            {!rows.length && (
              <tr>
                <td colSpan={7} className="muted" style={{ textAlign: 'center', padding: 24 }}>ยังไม่มีโค้ด</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <AdminModal
        open={modalOpen}
        title={form.editing ? 'แก้ไขโค้ด' : 'สร้างโค้ด'}
        onClose={closeModal}
        wide
      >
        <div className="admin-modal-form" style={{ display: 'grid', gap: 12 }}>
          <div>
            <div className="muted" style={{ fontSize: 12, marginBottom: 4 }}>ชื่อโค้ด *</div>
            <TextInput
              value={form.code}
              onChange={(e) => setForm((f) => ({
                ...f,
                code: e.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g, ''),
              }))}
              placeholder="เช่น GOLD100"
              maxLength={40}
              aria-label="ชื่อโค้ด"
            />
          </div>
          <div>
            <div className="muted" style={{ fontSize: 12, marginBottom: 4 }}>ชื่อแสดง (ไม่บังคับ)</div>
            <TextInput
              value={form.label}
              onChange={(e) => setForm((f) => ({ ...f, label: e.target.value }))}
              placeholder="แคมเปญ / โน้ตภายใน"
              aria-label="ชื่อแสดง"
            />
          </div>
          <div className="admin-modal-row" style={{ display: 'flex', flexWrap: 'wrap', gap: 10, marginBottom: 0 }}>
            <div style={{ flex: '1 1 140px' }}>
              <div className="muted" style={{ fontSize: 12, marginBottom: 4 }}>Gold ต่อคน *</div>
              <TextInput
                type="number"
                min={0.01}
                step={0.01}
                inputMode="decimal"
                value={String(form.goldPer)}
                onChange={(e) => setForm((f) => ({
                  ...f,
                  goldPer: Math.max(0.01, Number(e.target.value) || 0.01),
                }))}
                aria-label="Gold ต่อคน"
              />
            </div>
            <div style={{ flex: '1 1 140px' }}>
              <div className="muted" style={{ fontSize: 12, marginBottom: 4 }}>ลิมิต Gold รวม *</div>
              <TextInput
                type="number"
                min={0.01}
                step={0.01}
                inputMode="decimal"
                value={String(form.totalLimit)}
                onChange={(e) => setForm((f) => ({
                  ...f,
                  totalLimit: Math.max(0.01, Number(e.target.value) || 0.01),
                }))}
                aria-label="ลิมิต Gold รวม"
              />
            </div>
            <div style={{ flex: '1 1 140px' }}>
              <div className="muted" style={{ fontSize: 12, marginBottom: 4 }}>จำนวนคนใช้ได้</div>
              <TextInput
                type="number"
                min={1}
                step={1}
                inputMode="numeric"
                value={form.maxUsers}
                onChange={(e) => setForm((f) => ({
                  ...f,
                  maxUsers: e.target.value.replace(/[^\d]/g, ''),
                }))}
                placeholder="ว่าง = ตามลิมิต Gold"
                aria-label="จำนวนคนใช้ได้"
              />
            </div>
          </div>
          <div>
            <div className="muted" style={{ fontSize: 12, marginBottom: 4 }}>
              อีเมลที่ใช้ได้ (ว่าง = ทุกคน · บรรทัดละ 1 หรือคั่นด้วยจุลภาค)
            </div>
            <TextArea
              value={form.allowedEmailsText}
              onChange={(e) => setForm((f) => ({ ...f, allowedEmailsText: e.target.value }))}
              placeholder={'reader1@email.com\nreader2@email.com'}
              rows={4}
              aria-label="อีเมลที่ใช้ได้"
            />
          </div>
          <p className="muted" style={{ fontSize: 13, margin: 0, lineHeight: 1.45 }}>
            คนละ {form.goldPer} G · แจกได้สูงสุดประมาณ{' '}
            <strong style={{ color: 'var(--text)' }}>{previewMax}</strong> คน
            {maxUsersNum != null ? ` (จำกัด ${maxUsersNum} คน)` : ''}
            {allowedEmails.length > 0 ? ` · เฉพาะ ${allowedEmails.length} อีเมล` : ' · ไม่จำกัดอีเมล'}
            {' '}· ใช้ซ้ำไม่ได้
          </p>
          <div className="admin-modal-actions">
            <button type="button" className="btn btn-ghost" onClick={closeModal}>ยกเลิก</button>
            <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void save()}>
              {busy ? 'กำลังบันทึก…' : form.editing ? 'บันทึกการแก้' : 'สร้างโค้ด'}
            </button>
          </div>
        </div>
      </AdminModal>
    </div>
  );
}
