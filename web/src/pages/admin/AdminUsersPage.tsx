import { useEffect, useMemo, useState } from 'react';
import { AdminModal, AdminPageHeader } from '../../components/AdminModal';
import { Badge } from '../../components/Badge';
import { CoinAmount } from '../../components/CoinAmount';
import {
  DateRangePicker,
  inDateRange,
  type DateRangeValue,
} from '../../components/DateRangePicker';
import { MockBanner } from '../../components/MockBanner';
import { PillMenu } from '../../components/PillMenu';
import { Select } from '../../components/Select';
import { IconBack, IconChevronRight, IconCoin, IconPencil, IconX } from '../../components/icons';
import { useApp } from '../../context/AppContext';
import { api, isMockMode } from '../../lib/supabase';
import type { AdminUserRow } from '../../lib/api';
import type { CoinPack } from '../../lib/types';
import { SearchInput, TextInput } from '../../components/TextInput';
import { toast } from '../../components/Toast';
import { notifyError, notifyCode } from '../../lib/errors';

type StatusFilter = 'all' | 'active' | 'suspended' | 'closed';

const PAGE_SIZE = 10;

const STATUS_FILTERS: { value: StatusFilter; label: string }[] = [
  { value: 'all', label: 'ทุกสถานะ' },
  { value: 'active', label: 'ปกติ' },
  { value: 'suspended', label: 'ระงับ' },
  { value: 'closed', label: 'แบน' },
];

const FRAME_OPTIONS = [
  { value: 'none', label: 'ไม่มีกรอบ' },
  { value: 'bronze', label: 'Bronze' },
  { value: 'silver', label: 'Silver' },
  { value: 'gold', label: 'Gold' },
  { value: 'platinum', label: 'Platinum' },
];

function statusBadge(status: string): 'ok' | 'note' | 'danger' {
  if (status === 'active') return 'ok';
  if (status === 'suspended') return 'note';
  return 'danger';
}

function statusLabel(status: string): string {
  if (status === 'active') return 'ปกติ';
  if (status === 'suspended') return 'ระงับ';
  if (status === 'closed') return 'แบน';
  return status;
}

function authorStatusBadge(status: string): 'ok' | 'note' | 'danger' | 'ex' {
  if (status === 'approved') return 'ok';
  if (status === 'pending') return 'note';
  if (status === 'rejected' || status === 'suspended') return 'danger';
  return 'ex';
}

function authorStatusLabel(status: string): string {
  if (status === 'approved') return 'อนุมัติแล้ว';
  if (status === 'pending') return 'รอตรวจ';
  if (status === 'rejected') return 'ไม่อนุมัติ';
  if (status === 'suspended') return 'ระงับ';
  return status;
}

export function AdminUsersPage() {
  const { user, refresh, isMock } = useApp();
  const [rows, setRows] = useState<AdminUserRow[]>([]);
  const [packs, setPacks] = useState<CoinPack[]>([]);
  const [q, setQ] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [readRange, setReadRange] = useState<DateRangeValue>({ from: null, to: null });
  const [page, setPage] = useState(0);
  const [selectedId, setSelectedId] = useState('');
  const [packId, setPackId] = useState('');
  const [amount, setAmount] = useState(300);
  const [note, setNote] = useState('แอดมินใหญ่เติมยอดกำหนดเอง (soft-launch)');
  const [modNote, setModNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [busyUser, setBusyUser] = useState<string | null>(null);
  const [topupMode, setTopupMode] = useState<'pack' | 'custom'>('pack');
  const [topupOpen, setTopupOpen] = useState(false);
  const [cosmeticModal, setCosmeticModal] = useState<{
    target: AdminUserRow;
    avatar_url: string;
    comment_frame: string;
    author_banner_url: string;
  } | null>(null);
  const [statusModal, setStatusModal] = useState<{
    target: AdminUserRow;
    next: 'suspended' | 'closed';
  } | null>(null);
  async function load() {
    if (!api.listUsersForAdmin) {
      notifyCode('SYS-015');
      return;
    }
    try {
      setRows(await api.listUsersForAdmin());
    } catch (e) {
      notifyError(e);
    }
  }

  async function loadPacks() {
    try {
      const list = api.adminListCoinPacks
        ? await api.adminListCoinPacks()
        : await api.listPacks();
      const active = list.filter((p) => p.active !== false);
      setPacks(active);
      setPackId((prev) => {
        if (prev && active.some((p) => p.id === prev)) return prev;
        return active.find((p) => p.coins === 300)?.id ?? active[0]?.id ?? '';
      });
    } catch {
      setPacks([]);
    }
  }

  useEffect(() => {
    void load();
    void loadPacks();
  }, []);

  const selectedPack = packs.find((p) => p.id === packId);

  const accountOptions = useMemo(
    () =>
      rows.map((a) => ({
        value: a.user_id,
        label: `${a.email || a.user_id} · ${a.gold.toLocaleString()} · ${statusLabel(a.status)}${
          a.author_status ? ` · Creator(${a.author_status})` : ''
        }`,
      })),
    [rows],
  );

  const packOptions = useMemo(
    () =>
      packs.map((p) => ({
        value: p.id,
        label: `${p.name} · ฐาน ${p.coins}${p.bonus_coins > 0 ? ` +โบนัส ${p.bonus_coins}` : ''} · ฿${p.amount_thb}`,
      })),
    [packs],
  );

  function openTopup(userId?: string) {
    if (userId) setSelectedId(userId);
    setTopupOpen(true);
  }

  function closeTopup() {
    setTopupOpen(false);
    setTopupMode('pack');
  }

  function openCosmetics(target: AdminUserRow) {
    if (!api.adminSetProfileCosmetics) {
      notifyCode('SYS-015');
      return;
    }
    setCosmeticModal({
      target,
      avatar_url: target.avatar_url ?? '',
      comment_frame: target.comment_frame ?? 'none',
      author_banner_url: target.author_banner_url ?? '',
    });
  }

  function closeCosmetics() {
    setCosmeticModal(null);
  }

  const filtered = useMemo(() => {
    const hayQ = q.trim().toLowerCase();
    const hasRange = !!(readRange.from || readRange.to);
    return rows.filter((a) => {
      if (statusFilter !== 'all' && a.status !== statusFilter) return false;
      if (hasRange) {
        if (!a.last_read_at || !inDateRange(a.last_read_at, readRange)) return false;
      }
      if (!hayQ) return true;
      return `${a.email} ${a.display_name} ${a.author_display_name ?? ''}`.toLowerCase().includes(hayQ);
    });
  }, [rows, q, statusFilter, readRange]);

  const pages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, pages - 1);
  const pageRows = filtered.slice(safePage * PAGE_SIZE, safePage * PAGE_SIZE + PAGE_SIZE);

  useEffect(() => {
    setPage(0);
  }, [q, statusFilter, readRange]);

  async function grantPack() {
    if (!api.softMockTopupPack) {
      notifyCode('SYS-015');
      return;
    }
    const id = selectedId || filtered[0]?.user_id;
    if (!id) {
      notifyCode('VAL-153');
      return;
    }
    if (!packId || !selectedPack) {
      notifyCode('VAL-154');
      return;
    }
    setBusy(true);
    try {
      const r = await api.softMockTopupPack(packId, id);
      const bits = [
        `เติมแพ็ก «${selectedPack.name}»`,
        `ฐาน +${r.paid_coins}`,
        r.pack_bonus > 0 ? `โบนัสแพ็ก +${r.pack_bonus}` : null,
        r.cycle_bonus > 0 ? `โบนัสหลอด +${r.cycle_bonus}` : null,
        `ยอด ${Number(r.balance).toLocaleString('th-TH', { maximumFractionDigits: 2 })}`,
      ].filter(Boolean);
      toast.ok(bits.join(' · '));
      await load();
      await refresh();
    } catch (e) {
      notifyError(e);
    } finally {
      setBusy(false);
    }
  }

  async function grantCustom() {
    if (!api.adminGrantGold) {
      notifyCode('SYS-015');
      return;
    }
    const id = selectedId || filtered[0]?.user_id;
    if (!id) {
      notifyCode('VAL-153');
      return;
    }
    setBusy(true);
    try {
      const n = Math.round(Number(amount) * 100) / 100;
      if (!(n >= 0.01)) {
        notifyCode('VAL-155');
        return;
      }
      const r = await api.adminGrantGold(id, n, note.trim() || 'แอดมินเติมยอดกำหนดเอง soft-launch');
      const bonus = r.cycle_bonus ? ` · โบนัสหลอด +${Number(r.cycle_bonus).toLocaleString('th-TH')}` : '';
      toast.ok(`เติมสำเร็จ · ยอดใหม่ ${Number(r.balance).toLocaleString('th-TH', { maximumFractionDigits: 2 })}${bonus}`);
      await load();
      await refresh();
    } catch (e) {
      notifyError(e);
    } finally {
      setBusy(false);
    }
  }

  function openStatusModal(target: AdminUserRow, next: 'suspended' | 'closed') {
    if (!api.adminSetProfileStatus) {
      notifyCode('SYS-015');
      return;
    }
    if (user?.id === target.user_id) {
      notifyCode('ADM-023');
      return;
    }
    setModNote('');
    setStatusModal({ target, next });
  }

  function closeStatusModal() {
    setStatusModal(null);
    setModNote('');
  }

  async function confirmStatusChange() {
    if (!statusModal || !api.adminSetProfileStatus) return;
    const { target, next } = statusModal;
    const reason = modNote.trim();
    if (reason.length < 3) {
      notifyCode('VAL-200');
      return;
    }
    const label = next === 'suspended' ? 'ระงับ' : 'แบน';
    setBusyUser(target.user_id);
    try {
      const r = await api.adminSetProfileStatus(target.user_id, next, reason);
      toast.ok(`${label}แล้ว${r.devices_revoked ? ` · เตะออก ${r.devices_revoked} เครื่อง` : ''}`);
      closeStatusModal();
      await load();
    } catch (e) {
      notifyError(e);
    } finally {
      setBusyUser(null);
    }
  }

  async function restoreStatus(target: AdminUserRow) {
    if (!api.adminSetProfileStatus) {
      notifyCode('SYS-015');
      return;
    }
    if (user?.id === target.user_id) {
      notifyCode('ADM-023');
      return;
    }
    if (!window.confirm(`ปลดระงับบัญชี “${target.display_name || target.email}”?`)) return;
    setBusyUser(target.user_id);
    try {
      await api.adminSetProfileStatus(target.user_id, 'active', 'ปลดโดยแอดมิน');
      toast.ok('ปลดระงับแล้ว');
      await load();
    } catch (e) {
      notifyError(e);
    } finally {
      setBusyUser(null);
    }
  }

  async function saveCosmetics() {
    if (!cosmeticModal || !api.adminSetProfileCosmetics) return;
    setBusyUser(cosmeticModal.target.user_id);
    try {
      await api.adminSetProfileCosmetics(cosmeticModal.target.user_id, {
        avatar_url: cosmeticModal.avatar_url.trim() || null,
        comment_frame: cosmeticModal.comment_frame || 'none',
        author_banner_url: cosmeticModal.author_banner_url.trim() || null,
      });
      toast.ok('อัปเดตของตกแต่งแล้ว');
      closeCosmetics();
      await load();
    } catch (e) {
      notifyError(e);
    } finally {
      setBusyUser(null);
    }
  }

  return (
    <div className="admin-page">
      <AdminPageHeader
        title="ผู้ใช้ / ระงับ·แบน / เติมเหรียญ"
        desc="เติมด้วยแพ็ก CMS เดียวกับหน้าผู้ใช้ (ยอดฐาน · โบนัสแพ็ก · หลอด) · ระงับ/แบนบัญชี"
        action={(
          <button type="button" className="btn btn-primary" onClick={() => openTopup()}>
            <IconCoin size={18} />
            <span>เติมเงิน</span>
          </button>
        )}
      />
      {(isMock || isMockMode) && (
        <MockBanner>ตอนนี้อยู่โหมด mock · บน prod รัน migration 0048 แล้วใช้ RPC admin_set_profile_status</MockBanner>
      )}

      <AdminModal open={topupOpen} title="เติมเงิน" onClose={closeTopup}>
        <div style={{ display: 'grid', gap: 12 }}>
          <div className="admin-topup-tabs" role="tablist" aria-label="โหมดการเติม">
            <button
              type="button"
              role="tab"
              aria-selected={topupMode === 'pack'}
              className={topupMode === 'pack' ? 'on' : undefined}
              onClick={() => setTopupMode('pack')}
            >
              เติมตามแพ็ก
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={topupMode === 'custom'}
              className={topupMode === 'custom' ? 'on' : undefined}
              onClick={() => setTopupMode('custom')}
            >
              เติมกำหนดจำนวน
            </button>
          </div>

          <label>
            <div className="muted" style={{ fontSize: 12, marginBottom: 4 }}>เลือกบัญชี</div>
            <Select
              value={selectedId}
              onChange={setSelectedId}
              options={accountOptions}
              placeholder="พิมพ์อีเมล / ชื่อเพื่อค้นหา"
              searchable
              aria-label="เลือกบัญชี"
            />
          </label>

          {topupMode === 'pack' ? (
            <>
              <label>
                <div className="muted" style={{ fontSize: 12, marginBottom: 4 }}>แพ็ก CMS</div>
                <Select
                  value={packId}
                  onChange={setPackId}
                  options={packOptions}
                  placeholder="— เลือกแพ็ก —"
                  aria-label="แพ็ก CMS"
                />
              </label>
              {selectedPack && (
                <div className="muted" style={{ fontSize: 13, lineHeight: 1.5, display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
                  <span>จะได้</span>
                  <CoinAmount value={selectedPack.coins} size={16} />
                  {selectedPack.bonus_coins > 0 && (
                    <>
                      <span>+ โบนัสแพ็ก</span>
                      <CoinAmount value={selectedPack.bonus_coins} size={16} />
                      <span>
                        ({(selectedPack.bonus_claim_limit ?? 0) <= 0
                          ? 'ทุกครั้ง'
                          : selectedPack.bonus_claim_limit === 1
                            ? 'ครั้งแรก'
                            : `${selectedPack.bonus_claim_limit} ครั้งแรก`})
                      </span>
                    </>
                  )}
                </div>
              )}
              <button
                type="button"
                className="btn btn-primary"
                disabled={busy || !packId}
                onClick={() => { void grantPack(); }}
              >
                {busy ? 'กำลังเติม…' : 'เติมตามแพ็ก'}
              </button>
            </>
          ) : (
            <>
              <div>
                <div className="muted" style={{ fontSize: 12, marginBottom: 4 }}>จำนวนเหรียญ</div>
                <TextInput
                  type="number"
                  min={0.01}
                  max={1000000}
                  step={0.01}
                  inputMode="decimal"
                  value={Number.isFinite(amount) ? String(amount) : ''}
                  onChange={(e) => setAmount(Number(e.target.value))}
                  leadingIcon={<IconCoin size={18} />}
                  aria-label="จำนวนเหรียญ"
                />
                <div style={{ display: 'flex', gap: 8, marginTop: 8, flexWrap: 'wrap' }}>
                  {[50, 100, 300, 1000, 5000].map((n) => (
                    <button key={n} type="button" className="btn btn-ghost btn-sm" onClick={() => setAmount(n)}>+{n}</button>
                  ))}
                </div>
              </div>
              <div>
                <div className="muted" style={{ fontSize: 12, marginBottom: 4 }}>หมายเหตุ (อย่างน้อย 10 ตัวอักษบนโหมดจริง)</div>
                <TextInput
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  leadingIcon={<IconPencil size={18} />}
                  placeholder="เช่น เติมทดแทน / soft-launch"
                  aria-label="หมายเหตุการเติม"
                />
              </div>
              <button type="button" className="btn btn-primary" disabled={busy} onClick={() => { void grantCustom(); }}>
                {busy ? 'กำลังเติม…' : 'เติมกำหนดจำนวน'}
              </button>
            </>
          )}
        </div>
      </AdminModal>

      <AdminModal
        open={!!statusModal}
        title={statusModal?.next === 'closed' ? 'แบนบัญชี' : 'ระงับบัญชี'}
        onClose={closeStatusModal}
      >
        {statusModal && (
          <div className="admin-detail">
            <p className="muted" style={{ fontSize: 13, margin: '0 0 12px', lineHeight: 1.45 }}>
              {statusModal.next === 'closed' ? 'แบน' : 'ระงับ'}บัญชี “
              {statusModal.target.display_name || statusModal.target.email}”
              {statusModal.next === 'closed' ? ' · เตะออกจากทุกเครื่อง' : ''}
            </p>
            <label className="field">
              <span>เหตุผล</span>
              <TextInput
                value={modNote}
                onChange={(e) => setModNote(e.target.value)}
                placeholder="เช่น สแปม / แชร์ไอดี / ละเมิดข้อกำหนด"
                autoFocus
                aria-label="เหตุผล"
              />
            </label>
            <div className="admin-modal-actions">
              <button type="button" className="btn btn-ghost" onClick={closeStatusModal}>
                ยกเลิก
              </button>
              <button
                type="button"
                className={statusModal.next === 'closed' ? 'btn btn-danger' : 'btn btn-primary'}
                disabled={busyUser === statusModal.target.user_id}
                onClick={() => { void confirmStatusChange(); }}
              >
                {busyUser === statusModal.target.user_id
                  ? 'กำลังดำเนินการ…'
                  : statusModal.next === 'closed'
                    ? 'ยืนยันแบน'
                    : 'ยืนยันระงับ'}
              </button>
            </div>
          </div>
        )}
      </AdminModal>

      <AdminModal
        open={!!cosmeticModal}
        title="ของตกแต่งโปรไฟล์"
        onClose={closeCosmetics}
      >
        {cosmeticModal && (
          <div className="admin-detail">
            <p className="muted" style={{ fontSize: 13, margin: '0 0 12px', lineHeight: 1.45 }}>
              กำหนดของตกแต่งให้ “{cosmeticModal.target.display_name || cosmeticModal.target.email}”
            </p>
            <label className="field">
              <span>URL รูปโปรไฟล์</span>
              <TextInput
                value={cosmeticModal.avatar_url}
                onChange={(e) => setCosmeticModal({ ...cosmeticModal, avatar_url: e.target.value })}
                placeholder="https://..."
                aria-label="URL รูปโปรไฟล์"
              />
            </label>
            <label className="field">
              <span>กรอบคอมเมนต์</span>
              <Select
                value={cosmeticModal.comment_frame}
                onChange={(v) => setCosmeticModal({ ...cosmeticModal, comment_frame: v })}
                options={FRAME_OPTIONS}
                aria-label="กรอบคอมเมนต์"
              />
            </label>
            {cosmeticModal.target.author_id ? (
              <label className="field">
                <span>URL พื้นหลัง Creator</span>
                <TextInput
                  value={cosmeticModal.author_banner_url}
                  onChange={(e) => setCosmeticModal({ ...cosmeticModal, author_banner_url: e.target.value })}
                  placeholder="https://..."
                  aria-label="URL พื้นหลัง Creator"
                />
              </label>
            ) : null}
            <div className="admin-modal-actions">
              <button type="button" className="btn btn-ghost" onClick={closeCosmetics}>
                ยกเลิก
              </button>
              <button
                type="button"
                className="btn btn-primary"
                disabled={busyUser === cosmeticModal.target.user_id}
                onClick={() => { void saveCosmetics(); }}
              >
                {busyUser === cosmeticModal.target.user_id ? 'กำลังบันทึก…' : 'บันทึก'}
              </button>
            </div>
          </div>
        )}
      </AdminModal>

      <div className="card admin-table-card" style={{ marginTop: 14 }}>
        <div style={{ display: 'flex', gap: 10, marginBottom: 12, flexWrap: 'wrap', alignItems: 'center' }}>
          <SearchInput
            variant="pill"
            size="sm"
            placeholder="ค้นหาอีเมล / ชื่อ"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onClear={() => setQ('')}
            aria-label="ค้นหาผู้ใช้"
            shellClassName="admin-users-search"
          />
          <PillMenu value={statusFilter} options={STATUS_FILTERS} onChange={setStatusFilter} ariaLabel="กรองสถานะบัญชี" />
          <DateRangePicker
            value={readRange}
            onChange={setReadRange}
            aria-label="กรองตามวันที่อ่านล่าสุด"
          />
          {(readRange.from || readRange.to) && (
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => setReadRange({ from: null, to: null })}
              aria-label="ล้างช่วงวันที่"
            >
              <IconX size={14} />
              <span>ล้างวันที่</span>
            </button>
          )}
          <span className="muted" style={{ fontSize: 12 }}>
            {filtered.length} รายการ
            {filtered.length > PAGE_SIZE ? ` · หน้า ${safePage + 1}/${pages}` : ''}
          </span>
        </div>
        <div className="admin-table-scroll">
          <table className="admin-table">
            <thead>
              <tr>
                <th>ผู้ใช้</th>
                <th>สถานะ</th>
                <th>Gold</th>
                <th>CRM</th>
                <th>Creator</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {pageRows.map((a) => {
                const self = user?.id === a.user_id;
                const busyRow = busyUser === a.user_id;
                return (
                  <tr key={a.user_id}>
                    <td>
                      <div style={{ fontWeight: 600 }}>{a.display_name || a.email || a.user_id}</div>
                      <div className="muted" style={{ fontSize: 12 }}>{a.email}</div>
                      {a.last_read_at && (
                        <div className="muted" style={{ fontSize: 11 }}>อ่านล่าสุด {a.last_read_at.slice(0, 10)}</div>
                      )}
                    </td>
                    <td><Badge kind={statusBadge(a.status)}>{statusLabel(a.status)}</Badge></td>
                    <td style={{ fontWeight: 700 }}>{a.gold.toLocaleString()}</td>
                    <td className="muted" style={{ fontSize: 11 }}>
                      {(a.crm_tags ?? []).length ? (a.crm_tags ?? []).join(', ') : '—'}
                      {a.crm_notes ? (
                        <div style={{ marginTop: 2, maxWidth: 160, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {a.crm_notes}
                        </div>
                      ) : null}
                    </td>
                    <td style={{ fontSize: 12 }}>
                      {a.author_status ? (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 4, alignItems: 'flex-start' }}>
                          <span style={{ fontWeight: 600 }}>{a.author_display_name || '—'}</span>
                          <Badge kind={authorStatusBadge(a.author_status)}>
                            {authorStatusLabel(a.author_status)}
                          </Badge>
                        </div>
                      ) : (
                        <span className="muted">—</span>
                      )}
                    </td>
                    <td>
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          onClick={() => openTopup(a.user_id)}
                        >
                          เติมเงิน
                        </button>
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          disabled={busyRow}
                          onClick={() => openCosmetics(a)}
                        >
                          ตกแต่ง
                        </button>
                        {a.status !== 'active' && (
                          <button
                            type="button"
                            className="btn btn-primary btn-sm"
                            disabled={busyRow || self}
                            onClick={() => { void restoreStatus(a); }}
                          >
                            ปลด
                          </button>
                        )}
                        {a.status === 'active' && (
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            disabled={busyRow || self}
                            onClick={() => openStatusModal(a, 'suspended')}
                          >
                            ระงับ
                          </button>
                        )}
                        {a.status !== 'closed' && (
                          <button
                            type="button"
                            className="btn btn-danger btn-sm"
                            disabled={busyRow || self}
                            onClick={() => openStatusModal(a, 'closed')}
                          >
                            แบน
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
              {!pageRows.length && (
                <tr><td colSpan={6} className="muted" style={{ padding: 20 }}>ไม่พบบัญชี</td></tr>
              )}
            </tbody>
          </table>
        </div>
        {filtered.length > PAGE_SIZE && (
          <div className="row-between" style={{ marginTop: 12, gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
            <span className="muted" style={{ fontSize: 13 }}>
              ทั้งหมด {filtered.length} รายการ · หน้า {safePage + 1} / {pages}
            </span>
            <div style={{ display: 'flex', gap: 8 }}>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                disabled={safePage <= 0}
                onClick={() => setPage(safePage - 1)}
              >
                <IconBack size={16} />
                <span>ก่อนหน้า</span>
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                disabled={safePage + 1 >= pages}
                onClick={() => setPage(safePage + 1)}
              >
                <span>ถัดไป</span>
                <IconChevronRight size={16} />
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
