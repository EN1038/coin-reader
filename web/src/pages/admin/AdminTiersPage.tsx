import { useEffect, useState } from 'react';
import { AdminEditButton } from '../../components/AdminEditButton';
import { AdminModal, AdminPageHeader } from '../../components/AdminModal';
import { Badge } from '../../components/Badge';
import { IconPlus, IconTrash } from '../../components/icons';
import { MockBanner } from '../../components/MockBanner';
import { Select } from '../../components/Select';
import { Switch } from '../../components/Switch';
import { TextInput } from '../../components/TextInput';
import { useApp, errMessage } from '../../context/AppContext';
import type {
  AdminUserRow,
  WriterDealCodeRow,
  WriterDealStatus,
  WriterTierDefRow,
  WriterTierHistoryRow,
} from '../../lib/api';
import type { WriterAchievementInfo } from '../../lib/types';
import { api, isMockMode } from '../../lib/supabase';
import { toast } from '../../components/Toast';

type TierTab = 'defs' | 'deals' | 'creators' | 'history';

const TABS: { id: TierTab; label: string }[] = [
  { id: 'defs', label: 'ระดับ' },
  { id: 'deals', label: 'รหัสดีล' },
  { id: 'creators', label: 'Creator' },
  { id: 'history', label: 'ประวัติ' },
];

const LOCK_OPTIONS = [
  { value: '0', label: 'ไม่ล็อค' },
  { value: '1', label: '1 เดือน' },
  { value: '2', label: '2 เดือน' },
  { value: '3', label: '3 เดือน' },
  { value: '6', label: '6 เดือน' },
  { value: '12', label: '12 เดือน' },
] as const;

function tierActionError(e: unknown) {
  const msg = errMessage(e);
  if (msg.includes('BASE_TIER_LOCKED')) return 'ระดับเริ่มต้น (t1) ลบไม่ได้';
  if (msg.includes('LAST_TIER')) return 'ต้องเหลืออย่างน้อย 1 ระดับ';
  if (msg.includes('TIER_IN_USE_AUTHORS')) return 'มี Creator ใช้อยู่ — ย้ายระดับก่อนลบ';
  if (msg.includes('TIER_IN_USE_DEALS')) return 'มีรหัสดีลอ้างอิงอยู่ — เปลี่ยนดีลก่อนลบ';
  if (msg.includes('TIER_IN_USE_HISTORY')) return 'มีประวัติใช้อยู่ — ลบไม่ได้';
  if (msg.includes('TIER_LIMIT')) return 'ครบจำนวนระดับสูงสุดแล้ว';
  if (msg.includes('TIER_NOT_FOUND')) return 'ไม่พบระดับนี้';
  return msg;
}

function dealStatusLabel(status: WriterDealStatus) {
  if (status === 'suspended') return 'ระงับ';
  if (status === 'cancelled') return 'ยกเลิก';
  return 'ใช้งาน';
}

function dealStatusBadge(status: WriterDealStatus) {
  if (status === 'suspended') return 'note' as const;
  if (status === 'cancelled') return 'danger' as const;
  return 'ok' as const;
}

export function AdminTiersPage() {
  const { isMock } = useApp();
  const [tab, setTab] = useState<TierTab>('defs');
  const [defs, setDefs] = useState<WriterTierDefRow[]>([]);
  const [deals, setDeals] = useState<WriterDealCodeRow[]>([]);
  const [authors, setAuthors] = useState<AdminUserRow[]>([]);
  const [history, setHistory] = useState<WriterTierHistoryRow[]>([]);
  const [achMap, setAchMap] = useState<Record<string, WriterAchievementInfo>>({});
  const [dealBusy, setDealBusy] = useState<string | null>(null);
  const emptyDealForm = {
    code: '',
    label: '',
    start_tier_id: 't4',
    lock_months: 3,
    note: '',
  };
  const [dealForm, setDealForm] = useState(emptyDealForm);
  const [dealModalOpen, setDealModalOpen] = useState(false);
  const [dealEditingCode, setDealEditingCode] = useState<string | null>(null);
  const [dealSaveBusy, setDealSaveBusy] = useState(false);
  const [editDef, setEditDef] = useState<WriterTierDefRow | null>(null);
  const [feePercent, setFeePercent] = useState('15');
  const [payoutsText, setPayoutsText] = useState('');
  const [defBusy, setDefBusy] = useState(false);
  const [createBusy, setCreateBusy] = useState(false);
  const [deleteBusyId, setDeleteBusyId] = useState<string | null>(null);
  const [authorEdit, setAuthorEdit] = useState<{
    authorId: string;
    name: string;
    tierId: string;
    lockMonths: number;
    note: string;
  } | null>(null);
  const [authorSaveBusy, setAuthorSaveBusy] = useState(false);

  async function load() {
    try {
      const [d, users, hist, dealRows] = await Promise.all([
        api.listWriterTierDefs?.() ?? Promise.resolve([]),
        api.listUsersForAdmin?.() ?? Promise.resolve([]),
        api.listWriterTierHistory?.() ?? Promise.resolve([]),
        api.listWriterDealCodes?.() ?? Promise.resolve([]),
      ]);
      setDefs(d);
      setDeals(dealRows);
      const approved = users.filter((u) => u.author_status === 'approved' && u.author_id);
      setAuthors(approved);
      setHistory(hist);
      const next: typeof achMap = {};
      for (const a of approved) {
        if (!a.author_id || !api.writerAchievement) continue;
        try {
          next[a.author_id] = await api.writerAchievement(a.author_id);
        } catch {
          /* ignore per-row */
        }
      }
      setAchMap(next);
    } catch (e) {
      toast.error(errMessage(e));
    }
  }

  useEffect(() => {
    void load();
  }, []);

  function openEditDef(row: WriterTierDefRow) {
    setEditDef({ ...row });
    setFeePercent(String(Math.round((row.fee_bps / 100) * 100) / 100));
    setPayoutsText(row.payouts_per_month == null ? '' : String(row.payouts_per_month));
  }

  function closeEditDef() {
    setEditDef(null);
  }

  async function createDef() {
    if (!api.adminCreateWriterTierDef) {
      toast.error('API เพิ่มระดับยังไม่พร้อม — รัน migration 0075');
      return;
    }
    setCreateBusy(true);
    try {
      const created = await api.adminCreateWriterTierDef();
      toast.ok(`เพิ่ม ${created.label} แล้ว`);
      await load();
      openEditDef(created);
    } catch (e) {
      toast.error(tierActionError(e));
    } finally {
      setCreateBusy(false);
    }
  }

  async function deleteDef(row: WriterTierDefRow) {
    if (!api.adminDeleteWriterTierDef) {
      toast.error('API ลบระดับยังไม่พร้อม — รัน migration 0075');
      return;
    }
    if (row.id === 't1') {
      toast.error('ระดับเริ่มต้น (t1) ลบไม่ได้');
      return;
    }
    const ok = window.confirm(`ลบระดับ ${row.label} (${row.id})?\nลบได้เฉพาะเมื่อไม่มี Creator / ดีล / ประวัติใช้อยู่`);
    if (!ok) return;
    setDeleteBusyId(row.id);
    try {
      await api.adminDeleteWriterTierDef(row.id);
      toast.ok(`ลบ ${row.label} แล้ว`);
      if (editDef?.id === row.id) closeEditDef();
      await load();
    } catch (e) {
      toast.error(tierActionError(e));
    } finally {
      setDeleteBusyId(null);
    }
  }

  async function saveDef() {
    if (!editDef || !api.adminUpsertWriterTierDef) {
      toast.error('API แก้ระดับยังไม่พร้อม — รัน migration 0072');
      return;
    }
    if (!editDef.label.trim()) {
      toast.error('กรอกชื่อระดับ');
      return;
    }
    const fee = Math.round(Number(feePercent) * 100);
    if (!(fee >= 0 && fee <= 10000) || !Number.isFinite(fee)) {
      toast.error('คอมมิชชั่นต้องอยู่ระหว่าง 0–100%');
      return;
    }
    if (editDef.promote_target < 0 || editDef.maintain_need < 0) {
      toast.error('เป้า/ยอดรักษาต้องไม่ติดลบ');
      return;
    }
    const payoutsRaw = payoutsText.trim();
    const payouts = payoutsRaw === '' ? null : Math.floor(Number(payoutsRaw));
    if (payouts != null && (!(payouts >= 1) || !Number.isFinite(payouts))) {
      toast.error('ถอนต่อเดือนอย่างน้อย 1 หรือเว้นว่าง = ไม่จำกัด');
      return;
    }
    const pmin = editDef.payout_min ?? 200;
    const pmax = editDef.payout_max ?? 20000;
    if (pmin < 0 || pmax < pmin) {
      toast.error('ช่วงถอน Diamond ไม่ถูกต้อง');
      return;
    }
    setDefBusy(true);
    try {
      const saved = await api.adminUpsertWriterTierDef({
        id: editDef.id,
        label: editDef.label.trim(),
        promote_target: Math.floor(editDef.promote_target),
        maintain_need: Math.floor(editDef.maintain_need),
        fee_bps: fee,
        payouts_per_month: payouts,
        payout_min: pmin,
        payout_max: pmax,
        can_promo_banner: Boolean(editDef.can_promo_banner),
      });
      toast.ok(`บันทึก ${saved.label} · คอม ${(saved.fee_bps / 100).toFixed(0)}%`);
      closeEditDef();
      await load();
    } catch (e) {
      toast.error(errMessage(e));
    } finally {
      setDefBusy(false);
    }
  }

  function openCreateDeal() {
    const defaultTier = defs.find((t) => t.id === 't4')?.id
      ?? defs[defs.length - 1]?.id
      ?? 't1';
    setDealEditingCode(null);
    setDealForm({ ...emptyDealForm, start_tier_id: defaultTier });
    setDealModalOpen(true);
  }

  function openEditDeal(deal: WriterDealCodeRow) {
    setDealEditingCode(deal.code);
    setDealForm({
      code: deal.code,
      label: deal.label,
      start_tier_id: deal.start_tier_id,
      lock_months: deal.lock_months,
      note: deal.note ?? '',
    });
    setDealModalOpen(true);
  }

  function closeDealModal() {
    setDealModalOpen(false);
    setDealEditingCode(null);
    setDealForm(emptyDealForm);
  }

  async function saveDeal() {
    if (!api.upsertWriterDealCode) return;
    if (!dealForm.code.trim()) {
      toast.error('กรอกรหัสแนะนำ');
      return;
    }
    setDealSaveBusy(true);
    try {
      const code = dealForm.code.trim().toUpperCase();
      const existing = dealEditingCode
        ? deals.find((d) => d.code === dealEditingCode)
        : undefined;
      const status = (existing?.status ?? (existing?.active === false ? 'suspended' : 'active')) as WriterDealStatus;
      await api.upsertWriterDealCode({
        code,
        label: dealForm.label.trim() || code,
        start_tier_id: dealForm.start_tier_id,
        lock_months: dealForm.lock_months,
        active: status === 'active',
        status: dealEditingCode ? status : 'active',
        note: dealForm.note,
      });
      toast.ok(dealEditingCode ? `อัปเดตดีล ${code}` : `สร้างดีล ${code}`);
      closeDealModal();
      await load();
    } catch (e) {
      toast.error(errMessage(e));
    } finally {
      setDealSaveBusy(false);
    }
  }

  async function setDealStatus(deal: WriterDealCodeRow, status: WriterDealStatus) {
    if (!api.upsertWriterDealCode) return;
    if (deal.code === '000' && status !== 'active') {
      toast.error('รหัส 000 เป็นดีลมาตรฐาน ระงับหรือยกเลิกไม่ได้');
      return;
    }
    if (status === 'cancelled') {
      const ok = window.confirm(`ยกเลิกดีล ${deal.code}?\nรหัสนี้จะใช้สมัคร Creator ไม่ได้จนกว่าจะเปิดใช้อีกครั้ง`);
      if (!ok) return;
    }
    setDealBusy(deal.code);
    try {
      await api.upsertWriterDealCode({
        code: deal.code,
        label: deal.label,
        start_tier_id: deal.start_tier_id,
        lock_months: deal.lock_months,
        status,
        active: status === 'active',
        note: deal.note ?? '',
      });
      toast.ok(
        status === 'active'
          ? `เปิดใช้ดีล ${deal.code} แล้ว`
          : status === 'suspended'
            ? `ระงับดีล ${deal.code} แล้ว`
            : `ยกเลิกดีล ${deal.code} แล้ว`,
      );
      await load();
    } catch (e) {
      toast.error(errMessage(e));
    } finally {
      setDealBusy(null);
    }
  }

  function openAuthorEdit(a: AdminUserRow) {
    if (!a.author_id) return;
    const ach = achMap[a.author_id];
    setAuthorEdit({
      authorId: a.author_id,
      name: a.author_display_name || a.display_name || a.email || a.author_id,
      tierId: ach?.tier_id ?? defs[0]?.id ?? 't1',
      lockMonths: 0,
      note: 'แอดมินปรับระดับ',
    });
  }

  function closeAuthorEdit() {
    setAuthorEdit(null);
  }

  async function saveAuthorTier() {
    if (!authorEdit || !api.adminSetWriterTier) return;
    if (!authorEdit.note.trim()) {
      toast.error('กรอกหมายเหตุ');
      return;
    }
    setAuthorSaveBusy(true);
    try {
      await api.adminSetWriterTier(
        authorEdit.authorId,
        authorEdit.tierId,
        authorEdit.note.trim(),
        authorEdit.lockMonths,
      );
      toast.ok(
        authorEdit.lockMonths > 0
          ? `ตั้ง ${authorEdit.tierId} · ล็อค ${authorEdit.lockMonths} เดือน`
          : `ตั้งระดับ ${authorEdit.tierId}`,
      );
      closeAuthorEdit();
      await load();
    } catch (e) {
      toast.error(errMessage(e));
    } finally {
      setAuthorSaveBusy(false);
    }
  }

  const headerAction = (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
      <button type="button" className="btn btn-ghost btn-sm" onClick={() => void load()}>
        รีเฟรช
      </button>
      {tab === 'defs' && (
        <button
          type="button"
          className="btn btn-primary btn-sm"
          disabled={createBusy}
          onClick={() => void createDef()}
        >
          <IconPlus size={16} />
          <span>{createBusy ? 'กำลังเพิ่ม…' : 'เพิ่มระดับ'}</span>
        </button>
      )}
      {tab === 'deals' && (
        <button type="button" className="btn btn-primary btn-sm" onClick={openCreateDeal}>
          <IconPlus size={16} />
          <span>เพิ่มรหัสดีล</span>
        </button>
      )}
    </div>
  );

  return (
    <div className="admin-page">
      <AdminPageHeader
        title="ระดับ Creator"
        desc="นิยามระดับ · รหัสดีลเซลล์ · ปรับระดับรายคน · ประวัติ"
        action={headerAction}
      />
      {(isMock || isMockMode) && (
        <MockBanner>โหมด mock แก้ในหน่วยความจำ · prod รัน migration 0075 สำหรับเพิ่ม/ลบระดับ</MockBanner>
      )}

      <div
        className="admin-topup-tabs"
        role="tablist"
        aria-label="หัวข้อระดับ Creator"
        style={{ gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', marginTop: 14, marginBottom: 14 }}
      >
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            className={tab === t.id ? 'on' : undefined}
            onClick={() => setTab(t.id)}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === 'defs' && (
        <div className="card admin-table-card" style={{ marginBottom: 14 }}>
          <table className="admin-table">
            <thead>
              <tr>
                <th>ระดับ</th>
                <th>คอมมิชชั่น</th>
                <th>เป้าเลื่อน</th>
                <th>ยอดรักษา / เดือน</th>
                <th>ถอน / เดือน</th>
                <th>แบนเนอร์</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {defs.map((t) => (
                <tr key={t.id}>
                  <td>
                    <div style={{ fontWeight: 700 }}>{t.label}</div>
                    <div className="muted" style={{ fontSize: 11 }}>{t.id}</div>
                  </td>
                  <td>{(t.fee_bps / 100).toFixed(0)}%</td>
                  <td>{t.promote_target === 0 ? 'เริ่มต้น' : t.promote_target.toLocaleString()}</td>
                  <td>{t.maintain_need === 0 ? '—' : t.maintain_need.toLocaleString()}</td>
                  <td>
                    {t.payouts_per_month == null ? 'ไม่จำกัด' : `${t.payouts_per_month} ครั้ง`}
                    <div className="muted" style={{ fontSize: 11 }}>
                      {(t.payout_min ?? 200).toLocaleString()}–{(t.payout_max ?? 20000).toLocaleString()} D
                    </div>
                  </td>
                  <td>{t.can_promo_banner ? 'ได้' : '—'}</td>
                  <td style={{ textAlign: 'right' }}>
                    <div style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}>
                      <AdminEditButton onClick={() => openEditDef(t)} aria-label={`แก้ไข ${t.label}`} />
                      {t.id !== 't1' && (
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          disabled={deleteBusyId === t.id}
                          onClick={() => void deleteDef(t)}
                          aria-label={`ลบ ${t.label}`}
                          title="ลบระดับ"
                          style={{ color: 'var(--danger)', paddingInline: 8 }}
                        >
                          <IconTrash size={16} />
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
              {!defs.length && (
                <tr><td colSpan={7} className="muted" style={{ padding: 16 }}>ยังไม่มีข้อมูลระดับ</td></tr>
              )}
            </tbody>
          </table>
          <p className="muted" style={{ fontSize: 12, margin: '10px 4px 0', lineHeight: 1.45 }}>
            เลื่อนกลางเดือน ม.ค. → ข้ามตรวจรักษาตอนขึ้น ก.พ. · ต้องรักษายอดภายในวันที่ 1 มี.ค. (ยอดเดือนก.พ.)
            {' '}· ลบระดับได้เมื่อไม่มี Creator / ดีล / ประวัติอ้างอิง · t1 ลบไม่ได้
          </p>
        </div>
      )}

      {tab === 'deals' && (
        <div className="card admin-table-card" style={{ marginBottom: 14 }}>
          <p className="muted" style={{ fontSize: 12, margin: '0 0 12px', lineHeight: 1.45 }}>
            Creator ต้องกรอกรหัสตอนสมัคร · แต่ละรหัสกำหนดระดับเริ่มต้น + จำนวนเดือนล็อค · หากไม่มีดีลให้ใช้ <strong>000</strong>
            {' '}· ระงับชั่วคราวได้ / ยกเลิกเมื่อปิดดีลถาวร · รหัสที่ระงับหรือยกเลิกใช้สมัครไม่ได้
          </p>
          <table className="admin-table">
            <thead>
              <tr>
                <th>รหัส</th>
                <th>ชื่อดีล</th>
                <th>เริ่มที่</th>
                <th>ล็อค (เดือน)</th>
                <th>สถานะ</th>
                <th>หมายเหตุ</th>
                <th>จัดการ</th>
              </tr>
            </thead>
            <tbody>
              {deals.map((d) => {
                const status = d.status ?? (d.active ? 'active' : 'suspended');
                const lockedDefault = d.code === '000';
                return (
                  <tr key={d.code}>
                    <td style={{ fontWeight: 700 }}>{d.code}</td>
                    <td>{d.label}</td>
                    <td>{d.start_tier_id}</td>
                    <td>{d.lock_months}</td>
                    <td><Badge kind={dealStatusBadge(status)}>{dealStatusLabel(status)}</Badge></td>
                    <td className="muted" style={{ fontSize: 12 }}>{d.note || '—'}</td>
                    <td>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
                        <AdminEditButton onClick={() => openEditDeal(d)} aria-label={`แก้ไขดีล ${d.code}`} />
                        {status !== 'active' && (
                          <button
                            type="button"
                            className="btn btn-primary btn-sm"
                            disabled={dealBusy === d.code}
                            onClick={() => void setDealStatus(d, 'active')}
                          >
                            เปิดใช้
                          </button>
                        )}
                        {status === 'active' && !lockedDefault && (
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            disabled={dealBusy === d.code}
                            onClick={() => void setDealStatus(d, 'suspended')}
                          >
                            ระงับ
                          </button>
                        )}
                        {status !== 'cancelled' && !lockedDefault && (
                          <button
                            type="button"
                            className="btn btn-danger btn-sm"
                            disabled={dealBusy === d.code}
                            onClick={() => void setDealStatus(d, 'cancelled')}
                          >
                            ยกเลิก
                          </button>
                        )}
                        {lockedDefault && (
                          <span className="muted" style={{ fontSize: 11 }}>มาตรฐาน · ปิดไม่ได้</span>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
              {!deals.length && (
                <tr><td colSpan={7} className="muted" style={{ padding: 16 }}>ยังไม่มีรหัสดีล</td></tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'creators' && (
        <div className="card admin-table-card" style={{ marginBottom: 14 }}>
          <table className="admin-table">
            <thead>
              <tr>
                <th>Creator</th>
                <th>ระดับ</th>
                <th>เดือนนี้</th>
                <th>คอม / ถอน</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {authors.map((a) => {
                const ach = a.author_id ? achMap[a.author_id] : undefined;
                return (
                  <tr key={a.user_id}>
                    <td>
                      <div style={{ fontWeight: 600 }}>{a.author_display_name || a.display_name}</div>
                      <div className="muted" style={{ fontSize: 12 }}>{a.email}</div>
                    </td>
                    <td>
                      {ach ? (
                        <>
                          <div className={`tier-badge tier-writer tier-${ach.tier_id}`}>
                            <span className="tier-badge-bob" aria-hidden />
                            {ach.tier_label}{ach.in_grace ? ' · grace' : ''}
                          </div>
                          {ach.tier_locked ? (
                            <div className="muted" style={{ fontSize: 11, marginTop: 4 }}>
                              ล็อคถึง {ach.tier_locked_until ? new Date(ach.tier_locked_until).toLocaleDateString('th-TH') : '—'}
                            </div>
                          ) : null}
                        </>
                      ) : '—'}
                    </td>
                    <td>
                      {ach ? (
                        <>
                          <div>{ach.month_sales.toLocaleString()}</div>
                          <div className="muted" style={{ fontSize: 11 }}>
                            รักษา {ach.maintain_need.toLocaleString()}
                            {ach.promote_target != null ? ` · เลื่อน ${ach.promote_target.toLocaleString()}` : ''}
                          </div>
                        </>
                      ) : '—'}
                    </td>
                    <td>
                      {ach ? (
                        <>
                          <div>{(ach.fee_bps / 100).toFixed(0)}%</div>
                          <div className="muted" style={{ fontSize: 11 }}>
                            ถอน {ach.payouts_used_this_month ?? 0}
                            {ach.payouts_per_month == null ? '/∞' : `/${ach.payouts_per_month}`}
                            {ach.can_promo_banner ? ' · แบนเนอร์' : ''}
                          </div>
                        </>
                      ) : '—'}
                    </td>
                    <td style={{ textAlign: 'right' }}>
                      {a.author_id && (
                        <AdminEditButton
                          onClick={() => openAuthorEdit(a)}
                          aria-label={`ปรับระดับ ${a.author_display_name || a.display_name}`}
                        />
                      )}
                    </td>
                  </tr>
                );
              })}
              {!authors.length && (
                <tr><td colSpan={5} className="muted" style={{ padding: 20 }}>ยังไม่มี Creator ที่อนุมัติ</td></tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'history' && (
        <div className="card admin-table-card">
          <table className="admin-table">
            <thead>
              <tr>
                <th>เวลา</th>
                <th>จาก → ถึง</th>
                <th>เหตุ</th>
                <th>ยอดเดือน</th>
                <th>หมายเหตุ</th>
              </tr>
            </thead>
            <tbody>
              {history.map((h) => (
                <tr key={h.id}>
                  <td className="muted" style={{ fontSize: 12 }}>{new Date(h.created_at).toLocaleString('th-TH')}</td>
                  <td style={{ fontWeight: 600 }}>{h.from_tier} → {h.to_tier}</td>
                  <td>{h.reason}</td>
                  <td>{h.month_sales.toLocaleString()}</td>
                  <td className="muted" style={{ fontSize: 12 }}>{h.note ?? '—'}</td>
                </tr>
              ))}
              {!history.length && (
                <tr><td colSpan={5} className="muted" style={{ padding: 20 }}>ยังไม่มีประวัติ</td></tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      <AdminModal
        open={!!authorEdit}
        title={authorEdit ? `ปรับระดับ · ${authorEdit.name}` : 'ปรับระดับ'}
        onClose={closeAuthorEdit}
      >
        {authorEdit && (
          <div className="admin-modal-form" style={{ display: 'grid', gap: 12 }}>
            <div>
              <div className="muted" style={{ fontSize: 12, marginBottom: 4 }}>ระดับ</div>
              <Select
                value={authorEdit.tierId}
                onChange={(v) => setAuthorEdit({ ...authorEdit, tierId: v })}
                options={defs.map((t) => ({
                  value: t.id,
                  label: `${t.label} (${(t.fee_bps / 100).toFixed(0)}%)`,
                }))}
                aria-label="เลือกระดับ"
              />
            </div>
            <div>
              <div className="muted" style={{ fontSize: 12, marginBottom: 4 }}>ล็อคระดับ (เดือน)</div>
              <Select
                value={String(authorEdit.lockMonths) as '0' | '1' | '2' | '3' | '6' | '12'}
                onChange={(v) => setAuthorEdit({ ...authorEdit, lockMonths: Number(v) })}
                options={[...LOCK_OPTIONS]}
                aria-label="จำนวนเดือนล็อค"
              />
              <p className="muted" style={{ fontSize: 11, margin: '6px 0 0', lineHeight: 1.4 }}>
                0 = ไม่ล็อค / ยกเลิกล็อคเมื่อบันทึก
              </p>
            </div>
            <div>
              <div className="muted" style={{ fontSize: 12, marginBottom: 4 }}>หมายเหตุ *</div>
              <TextInput
                value={authorEdit.note}
                onChange={(e) => setAuthorEdit({ ...authorEdit, note: e.target.value })}
                placeholder="เหตุผลที่ปรับระดับ"
                aria-label="หมายเหตุเมื่อปรับระดับ"
              />
            </div>
            <div className="admin-modal-actions">
              <button type="button" className="btn btn-ghost" onClick={closeAuthorEdit}>ยกเลิก</button>
              <button
                type="button"
                className="btn btn-primary"
                disabled={authorSaveBusy}
                onClick={() => void saveAuthorTier()}
              >
                {authorSaveBusy ? 'กำลังบันทึก…' : 'บันทึก'}
              </button>
            </div>
          </div>
        )}
      </AdminModal>

      <AdminModal
        open={dealModalOpen}
        title={dealEditingCode ? `แก้ดีล · ${dealEditingCode}` : 'เพิ่มรหัสดีล'}
        onClose={closeDealModal}
      >
        <div className="admin-modal-form" style={{ display: 'grid', gap: 12 }}>
          <div>
            <div className="muted" style={{ fontSize: 12, marginBottom: 4 }}>รหัส *</div>
            <TextInput
              value={dealForm.code}
              onChange={(e) => setDealForm((f) => ({ ...f, code: e.target.value.toUpperCase() }))}
              placeholder="เช่น T5-6M"
              disabled={!!dealEditingCode}
              aria-label="รหัสดีล"
            />
          </div>
          <div>
            <div className="muted" style={{ fontSize: 12, marginBottom: 4 }}>ชื่อดีล</div>
            <TextInput
              value={dealForm.label}
              onChange={(e) => setDealForm((f) => ({ ...f, label: e.target.value }))}
              placeholder="ชื่อที่แสดง"
              aria-label="ชื่อดีล"
            />
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
            <div style={{ flex: '1 1 140px' }}>
              <div className="muted" style={{ fontSize: 12, marginBottom: 4 }}>เริ่มที่ระดับ</div>
              <Select
                value={dealForm.start_tier_id}
                onChange={(v) => setDealForm((f) => ({ ...f, start_tier_id: v }))}
                options={(defs.length ? defs : [{ id: 't1', label: 'ระดับ 1' }]).map((t) => ({
                  value: t.id,
                  label: t.label,
                }))}
                aria-label="ระดับเริ่มต้น"
              />
            </div>
            <div style={{ flex: '1 1 140px' }}>
              <div className="muted" style={{ fontSize: 12, marginBottom: 4 }}>ล็อค (เดือน)</div>
              <Select
                value={String(dealForm.lock_months) as '0' | '1' | '2' | '3' | '6' | '12'}
                onChange={(v) => setDealForm((f) => ({ ...f, lock_months: Number(v) }))}
                options={[...LOCK_OPTIONS]}
                aria-label="จำนวนเดือนล็อค"
              />
            </div>
          </div>
          <div>
            <div className="muted" style={{ fontSize: 12, marginBottom: 4 }}>โน้ตเซลล์</div>
            <TextInput
              value={dealForm.note}
              onChange={(e) => setDealForm((f) => ({ ...f, note: e.target.value }))}
              placeholder="หมายเหตุภายใน"
              aria-label="โน้ตเซลล์"
            />
          </div>
          <div className="admin-modal-actions">
            <button type="button" className="btn btn-ghost" onClick={closeDealModal}>ยกเลิก</button>
            <button type="button" className="btn btn-primary" disabled={dealSaveBusy} onClick={() => void saveDeal()}>
              {dealSaveBusy ? 'กำลังบันทึก…' : dealEditingCode ? 'บันทึก' : 'สร้างรหัสดีล'}
            </button>
          </div>
        </div>
      </AdminModal>

      <AdminModal
        open={!!editDef}
        title={editDef ? `แก้ระดับ · ${editDef.id}` : 'แก้ระดับ'}
        onClose={closeEditDef}
        wide
      >
        {editDef && (
          <div className="admin-modal-form" style={{ display: 'grid', gap: 12 }}>
            <div>
              <div className="muted" style={{ fontSize: 12, marginBottom: 4 }}>ชื่อที่แสดง *</div>
              <TextInput
                value={editDef.label}
                onChange={(e) => setEditDef({ ...editDef, label: e.target.value })}
                aria-label="ชื่อระดับ"
              />
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
              <div style={{ flex: '1 1 120px' }}>
                <div className="muted" style={{ fontSize: 12, marginBottom: 4 }}>คอมมิชชั่น (%)</div>
                <TextInput
                  type="number"
                  min={0}
                  max={100}
                  step={0.01}
                  inputMode="decimal"
                  value={feePercent}
                  onChange={(e) => setFeePercent(e.target.value)}
                  aria-label="คอมมิชชั่นเปอร์เซ็นต์"
                />
              </div>
              <div style={{ flex: '1 1 120px' }}>
                <div className="muted" style={{ fontSize: 12, marginBottom: 4 }}>เป้าเลื่อน (ยอดเดือน)</div>
                <TextInput
                  type="number"
                  min={0}
                  step={1}
                  inputMode="numeric"
                  value={String(editDef.promote_target)}
                  onChange={(e) => setEditDef({
                    ...editDef,
                    promote_target: Math.max(0, Math.floor(Number(e.target.value) || 0)),
                  })}
                  aria-label="เป้าเลื่อน"
                />
              </div>
              <div style={{ flex: '1 1 120px' }}>
                <div className="muted" style={{ fontSize: 12, marginBottom: 4 }}>ยอดรักษา / เดือน</div>
                <TextInput
                  type="number"
                  min={0}
                  step={1}
                  inputMode="numeric"
                  value={String(editDef.maintain_need)}
                  onChange={(e) => setEditDef({
                    ...editDef,
                    maintain_need: Math.max(0, Math.floor(Number(e.target.value) || 0)),
                  })}
                  aria-label="ยอดรักษา"
                />
              </div>
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
              <div style={{ flex: '1 1 120px' }}>
                <div className="muted" style={{ fontSize: 12, marginBottom: 4 }}>ถอน / เดือน (ว่าง = ไม่จำกัด)</div>
                <TextInput
                  type="number"
                  min={1}
                  step={1}
                  inputMode="numeric"
                  value={payoutsText}
                  onChange={(e) => setPayoutsText(e.target.value.replace(/[^\d]/g, ''))}
                  placeholder="ไม่จำกัด"
                  aria-label="จำนวนครั้งถอนต่อเดือน"
                />
              </div>
              <div style={{ flex: '1 1 120px' }}>
                <div className="muted" style={{ fontSize: 12, marginBottom: 4 }}>ถอนขั้นต่ำ (D)</div>
                <TextInput
                  type="number"
                  min={0}
                  step={1}
                  inputMode="numeric"
                  value={String(editDef.payout_min ?? 200)}
                  onChange={(e) => setEditDef({
                    ...editDef,
                    payout_min: Math.max(0, Math.floor(Number(e.target.value) || 0)),
                  })}
                  aria-label="ถอนขั้นต่ำ"
                />
              </div>
              <div style={{ flex: '1 1 120px' }}>
                <div className="muted" style={{ fontSize: 12, marginBottom: 4 }}>ถอนสูงสุด (D)</div>
                <TextInput
                  type="number"
                  min={0}
                  step={1}
                  inputMode="numeric"
                  value={String(editDef.payout_max ?? 20000)}
                  onChange={(e) => setEditDef({
                    ...editDef,
                    payout_max: Math.max(0, Math.floor(Number(e.target.value) || 0)),
                  })}
                  aria-label="ถอนสูงสุด"
                />
              </div>
            </div>
            <div className="wf-switch-row" style={{ gap: 10 }}>
              <Switch
                checked={Boolean(editDef.can_promo_banner)}
                onChange={(on) => setEditDef({ ...editDef, can_promo_banner: on })}
                aria-label="สิทธิ์แบนเนอร์โปรโมต"
                className="ui-switch-sm"
              />
              <span style={{ fontSize: 13 }}>
                {editDef.can_promo_banner ? 'ขอแบนเนอร์โปรโมตได้' : 'ไม่มีสิทธิ์แบนเนอร์'}
              </span>
            </div>
            <div className="admin-modal-actions">
              <button type="button" className="btn btn-ghost" onClick={closeEditDef}>ยกเลิก</button>
              <button type="button" className="btn btn-primary" disabled={defBusy} onClick={() => void saveDef()}>
                {defBusy ? 'กำลังบันทึก…' : 'บันทึก'}
              </button>
            </div>
          </div>
        )}
      </AdminModal>
    </div>
  );
}
