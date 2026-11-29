import { useEffect, useMemo, useState } from 'react';
import { AdminEditButton } from '../../components/AdminEditButton';
import { AdminModal, AdminPageHeader } from '../../components/AdminModal';
import { Badge } from '../../components/Badge';
import { MockBanner } from '../../components/MockBanner';
import { Select } from '../../components/Select';
import { Switch } from '../../components/Switch';
import { IconPlus } from '../../components/icons';
import { TextInput } from '../../components/TextInput';
import { useApp, errMessage } from '../../context/AppContext';
import type { CoinPack } from '../../lib/types';
import { api, isMockMode } from '../../lib/supabase';
import { toast } from '../../components/Toast';

type BonusMode = 'every' | 'limited';

const emptyForm = () => ({
  id: '' as string,
  name: '',
  coins: 100,
  bonus: 0,
  bonusMode: 'every' as BonusMode,
  bonusTimes: 1,
  thb: 100,
  active: true,
});

function bonusLimitLabel(limit: number | undefined): string {
  const n = limit ?? 0;
  if (n <= 0) return 'ทุกครั้ง';
  if (n === 1) return 'ครั้งแรกเท่านั้น';
  return `${n} ครั้งแรก / คน`;
}

export function AdminCoinPacksPage() {
  const { isMock } = useApp();
  const [rows, setRows] = useState<CoinPack[]>([]);
  const [form, setForm] = useState(emptyForm);
  const [busy, setBusy] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);

  const totalGold = useMemo(
    () => Math.round((Number(form.coins) + Number(form.bonus)) * 100) / 100,
    [form.coins, form.bonus],
  );

  async function load() {
    if (!api.adminListCoinPacks) {
      toast.error('API แพ็กเกจยังไม่พร้อม');
      return;
    }
    try {
      setRows(await api.adminListCoinPacks());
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

  function openEdit(row: CoinPack) {
    const lim = row.bonus_claim_limit ?? 0;
    setForm({
      id: row.id,
      name: row.name,
      coins: row.coins,
      bonus: row.bonus_coins ?? 0,
      bonusMode: lim > 0 ? 'limited' : 'every',
      bonusTimes: lim > 0 ? lim : 1,
      thb: row.amount_thb,
      active: row.active,
    });
    setModalOpen(true);
  }

  function closeModal() {
    setModalOpen(false);
    setForm(emptyForm());
  }

  async function save() {
    if (!api.adminUpsertCoinPack) return;
    const name = form.name.trim();
    if (!name) {
      toast.error('กรอกชื่อแพ็ก');
      return;
    }
    const coins = Math.round(Number(form.coins) * 100) / 100;
    const bonus = Math.round(Number(form.bonus) * 100) / 100;
    const thb = Math.round(Number(form.thb) * 100) / 100;
    const bonusClaimLimit = form.bonusMode === 'every'
      ? 0
      : Math.max(1, Math.floor(Number(form.bonusTimes) || 1));
    if (!(coins >= 0.01)) {
      toast.error('ยอดฐานอย่างน้อย 0.01');
      return;
    }
    if (!(bonus >= 0)) {
      toast.error('โบนัสต้องไม่ติดลบ');
      return;
    }
    if (!(thb >= 0.01)) {
      toast.error('ราคาบาทอย่างน้อย 0.01');
      return;
    }
    if (bonus > 0 && form.bonusMode === 'limited' && !(bonusClaimLimit >= 1)) {
      toast.error('จำนวนครั้งโบนัสอย่างน้อย 1');
      return;
    }
    setBusy(true);
    try {
      const saved = await api.adminUpsertCoinPack({
        id: form.id || null,
        name,
        coins,
        bonus_coins: bonus,
        bonus_claim_limit: bonus > 0 ? bonusClaimLimit : 0,
        amount_thb: thb,
        active: form.active,
      });
      toast.ok(
        `บันทึก ${saved.name} · ฿${saved.amount_thb.toLocaleString('th-TH')} → รวม ${saved.coins + saved.bonus_coins} · โบนัส ${bonusLimitLabel(saved.bonus_claim_limit)}`,
      );
      closeModal();
      await load();
    } catch (e) {
      toast.error(errMessage(e));
    } finally {
      setBusy(false);
    }
  }

  async function toggleActive(row: CoinPack) {
    if (!api.adminUpsertCoinPack) return;
    try {
      await api.adminUpsertCoinPack({
        id: row.id,
        name: row.name,
        coins: row.coins,
        bonus_coins: row.bonus_coins ?? 0,
        bonus_claim_limit: row.bonus_claim_limit ?? 0,
        amount_thb: row.amount_thb,
        active: !row.active,
      });
      toast.ok(row.active ? `ปิด ${row.name}` : `เปิด ${row.name}`);
      await load();
    } catch (e) {
      toast.error(errMessage(e));
    }
  }

  return (
    <div className="admin-page">
      <AdminPageHeader
        title="แพ็กเกจเติมเหรียญ"
        desc="ชื่อแพ็ก · ราคาบาท · ยอดฐาน · โบนัสแพ็ก · เปิด/ปิด — ค่าเหล่านี้โชว์หน้า /wallet/topup ตามที่ตั้ง"
        action={(
          <button type="button" className="btn btn-primary" onClick={openCreate}>
            <IconPlus size={18} />
            <span>สร้างแพ็ก</span>
          </button>
        )}
      />
      {(isMock || isMockMode) && (
        <MockBanner>โหมด mock แก้แพ็กในหน่วยความจำ · prod ใช้ตาราง coin_packs</MockBanner>
      )}

      <div className="card admin-table-card" style={{ marginTop: 14 }}>
        <div className="row-between" style={{ marginBottom: 12 }}>
          <h3 style={{ margin: 0, fontSize: 15 }}>รายการแพ็ก</h3>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => void load()}>รีเฟรช</button>
        </div>
        <table className="admin-table">
          <thead>
            <tr>
              <th>ชื่อ (หน้าเติม)</th>
              <th>ราคา</th>
              <th>ยอดฐาน</th>
              <th>โบนัส</th>
              <th>ครั้งโบนัส</th>
              <th>รวม</th>
              <th>สถานะ</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const bonus = r.bonus_coins ?? 0;
              return (
                <tr key={r.id}>
                  <td style={{ fontWeight: 700 }}>{r.name}</td>
                  <td>฿{r.amount_thb.toLocaleString('th-TH', { maximumFractionDigits: 2 })}</td>
                  <td>{r.coins.toLocaleString('th-TH', { maximumFractionDigits: 2 })}</td>
                  <td>{bonus.toLocaleString('th-TH', { maximumFractionDigits: 2 })}</td>
                  <td className="muted" style={{ fontSize: 12 }}>
                    {bonus > 0 ? bonusLimitLabel(r.bonus_claim_limit) : '—'}
                  </td>
                  <td>{(r.coins + bonus).toLocaleString('th-TH', { maximumFractionDigits: 2 })}</td>
                  <td>
                    <Badge kind={r.active ? 'ok' : 'note'}>{r.active ? 'เปิด' : 'ปิด'}</Badge>
                  </td>
                  <td style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    <AdminEditButton onClick={() => openEdit(r)} aria-label={`แก้ไขแพ็ก ${r.name}`} />
                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => void toggleActive(r)}>
                      {r.active ? 'ปิด' : 'เปิด'}
                    </button>
                  </td>
                </tr>
              );
            })}
            {!rows.length && (
              <tr>
                <td colSpan={8} className="muted" style={{ textAlign: 'center', padding: 24 }}>ยังไม่มีแพ็ก</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <AdminModal
        open={modalOpen}
        title={form.id ? 'แก้ไขแพ็ก' : 'สร้างแพ็กใหม่'}
        onClose={closeModal}
        wide
      >
        <div className="admin-modal-form" style={{ display: 'grid', gap: 12 }}>
          <div>
            <div className="muted" style={{ fontSize: 12, marginBottom: 4 }}>
              ชื่อแพ็กที่โชว์หน้าเติม *
            </div>
            <TextInput
              value={form.name}
              onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
              placeholder="เช่น แพ็กทดลอง, แพ็กเริ่มต้น, แพ็กแนะนำ"
              maxLength={80}
              aria-label="ชื่อแพ็ก"
            />
            <div className="muted" style={{ fontSize: 12, marginTop: 4 }}>
              ข้อความนี้เป็นหัวข้อแพ็กบนหน้าเติมของลูกค้า — แก้แล้วขึ้นทันทีเมื่อบันทึก
            </div>
          </div>
          <div className="admin-modal-row" style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
            <div style={{ flex: '1 1 120px' }}>
              <div className="muted" style={{ fontSize: 12, marginBottom: 4 }}>ราคา (บาท) *</div>
              <TextInput
                type="number"
                min={0.01}
                step={0.01}
                inputMode="decimal"
                value={String(form.thb)}
                onChange={(e) => setForm((f) => ({ ...f, thb: Number(e.target.value) }))}
                aria-label="ราคาบาท"
              />
            </div>
            <div style={{ flex: '1 1 120px' }}>
              <div className="muted" style={{ fontSize: 12, marginBottom: 4 }}>ยอดฐาน (เหรียญ) *</div>
              <TextInput
                type="number"
                min={0.01}
                step={0.01}
                inputMode="decimal"
                value={String(form.coins)}
                onChange={(e) => setForm((f) => ({ ...f, coins: Number(e.target.value) }))}
                aria-label="ยอดฐานเหรียญ"
              />
            </div>
            <div style={{ flex: '1 1 120px' }}>
              <div className="muted" style={{ fontSize: 12, marginBottom: 4 }}>โบนัสแพ็ก (เหรียญ)</div>
              <TextInput
                type="number"
                min={0}
                step={0.01}
                inputMode="decimal"
                value={String(form.bonus)}
                onChange={(e) => setForm((f) => ({ ...f, bonus: Number(e.target.value) }))}
                aria-label="โบนัสแพ็ก"
              />
            </div>
          </div>
          {Number(form.bonus) > 0 && (
            <div style={{ display: 'grid', gap: 10, gridTemplateColumns: 'minmax(180px,1fr) minmax(120px,160px)' }}>
              <div>
                <div className="muted" style={{ fontSize: 12, marginBottom: 4 }}>โบนัสได้กี่ครั้ง (ต่อผู้ใช้)</div>
                <Select
                  id="pack-bonus-mode"
                  value={form.bonusMode}
                  aria-label="โบนัสได้กี่ครั้ง"
                  options={[
                    { value: 'every', label: 'ทุกครั้งที่เติมแพ็กนี้' },
                    { value: 'limited', label: 'จำกัดจำนวนครั้ง' },
                  ]}
                  onChange={(v) => setForm((f) => ({ ...f, bonusMode: v }))}
                />
              </div>
              {form.bonusMode === 'limited' && (
                <div>
                  <div className="muted" style={{ fontSize: 12, marginBottom: 4 }}>จำนวนครั้ง</div>
                  <TextInput
                    type="number"
                    min={1}
                    step={1}
                    inputMode="numeric"
                    value={String(form.bonusTimes)}
                    onChange={(e) => setForm((f) => ({ ...f, bonusTimes: Number(e.target.value) }))}
                    aria-label="จำนวนครั้งโบนัส"
                  />
                </div>
              )}
            </div>
          )}
          <div className="wf-switch-row" style={{ gap: 10 }}>
            <Switch
              checked={form.active}
              onChange={(on) => setForm((f) => ({ ...f, active: on }))}
              aria-label="เปิดแพ็ก"
              className="ui-switch-sm"
            />
            <span>{form.active ? 'เปิดขาย (โชว์หน้าเติม)' : 'ปิด (ไม่โชว์หน้าเติม)'}</span>
          </div>
          <div
            className="pack coin-pack-admin-preview"
            aria-label="ตัวอย่างบนหน้าเติม"
            style={{ pointerEvents: 'none', margin: 0 }}
          >
            <div className="pack-copy">
              <div className="pack-name">{form.name.trim() || 'ชื่อแพ็ก'}</div>
              <div className="amt" style={{ fontSize: 18, fontWeight: 700 }}>
                {Number(form.coins).toLocaleString('th-TH', { maximumFractionDigits: 2 })} เหรียญ
              </div>
              {Number(form.bonus) > 0 && (
                <div className="bonus">
                  +โบนัส {Number(form.bonus).toLocaleString('th-TH', { maximumFractionDigits: 2 })}
                  <span className="muted" style={{ fontWeight: 500 }}>
                    {' '}· {form.bonusMode === 'every' ? 'ทุกครั้ง' : `${Math.max(1, form.bonusTimes)} ครั้งแรก`}
                  </span>
                </div>
              )}
            </div>
            <div className="baht">
              {Number(form.thb).toLocaleString('th-TH', { maximumFractionDigits: 2 })} บาท
            </div>
          </div>
          <p className="muted" style={{ fontSize: 13, margin: 0, lineHeight: 1.45 }}>
            ลูกค้าจ่าย{' '}
            <strong style={{ color: 'var(--text)' }}>฿{Number(form.thb).toLocaleString('th-TH', { maximumFractionDigits: 2 })}</strong>
            {' '}→ ได้รวม{' '}
            <strong style={{ color: 'var(--text)' }}>{totalGold.toLocaleString('th-TH', { maximumFractionDigits: 2 })} เหรียญ</strong>
            {Number(form.bonus) > 0 ? ` (ฐาน ${form.coins} + โบนัส ${form.bonus})` : ''}
          </p>
          <div className="admin-modal-actions">
            <button type="button" className="btn btn-ghost" onClick={closeModal}>ยกเลิก</button>
            <button type="button" className="btn btn-primary" disabled={busy} onClick={() => { void save(); }}>
              {busy ? 'กำลังบันทึก…' : form.id ? 'บันทึกการแก้' : 'สร้างแพ็ก'}
            </button>
          </div>
        </div>
      </AdminModal>
    </div>
  );
}
