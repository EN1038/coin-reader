import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { AdminEditButton } from '../../components/AdminEditButton';
import { AdminModal, AdminPageHeader } from '../../components/AdminModal';
import { Badge } from '../../components/Badge';
import {
  DateRangePicker,
  parseDateKey,
  toDateKey,
  type DateRangeValue,
} from '../../components/DateRangePicker';
import { IconX } from '../../components/icons';
import { MockBanner } from '../../components/MockBanner';
import { Select } from '../../components/Select';
import { SearchInput, TextInput } from '../../components/TextInput';
import { toast } from '../../components/Toast';
import { useApp, errMessage } from '../../context/AppContext';
import type { ReaderRankDefRow } from '../../lib/api';
import type { ReaderCrmCohortKind, ReaderCrmCohortRow } from '../../lib/types';
import { api, isMockMode } from '../../lib/supabase';

type ReaderTab = 'ranks' | 'crm';

const TABS: { id: ReaderTab; label: string }[] = [
  { id: 'ranks', label: 'ยศ' },
  { id: 'crm', label: 'CRM' },
];

const FRAME_OPTS = [
  { value: 'none', label: 'none' },
  { value: 'bronze', label: 'bronze' },
  { value: 'silver', label: 'silver' },
  { value: 'gold', label: 'gold' },
  { value: 'platinum', label: 'platinum' },
];

const COHORTS: { value: ReaderCrmCohortKind; label: string }[] = [
  { value: 'inactive', label: 'ไม่ active (ไม่อ่าน)' },
  { value: 'never_topup', label: 'ไม่เคยเติม' },
  { value: 'one_and_done', label: 'เติมแล้วหาย' },
  { value: 'gold_idle', label: 'Gold ค้าง + ไม่อ่าน' },
  { value: 'stalled', label: 'ค้างชั้นหนังสือ / ประวัติ' },
  { value: 'unlocked_unread', label: 'ปลดแล้วไม่อ่าน' },
  { value: 'near_any', label: 'ใกล้ครบหลอด (ทั้งหมด)' },
  { value: 'near_mid', label: 'ใกล้ mid หลอด' },
  { value: 'near_full', label: 'ใกล้ full หลอด' },
];

const DEFAULT_LOOKBACK_DAYS = 14;

function lookbackRange(days: number): DateRangeValue {
  const end = new Date();
  const start = new Date(end.getFullYear(), end.getMonth(), end.getDate() - (Math.max(1, days) - 1));
  return { from: toDateKey(start), to: toDateKey(end) };
}

function rangeToDays(range: DateRangeValue): number {
  if (!range.from) return DEFAULT_LOOKBACK_DAYS;
  const from = parseDateKey(range.from);
  const to = range.to ? parseDateKey(range.to) : new Date();
  const fromMs = new Date(from.getFullYear(), from.getMonth(), from.getDate()).getTime();
  const toMs = new Date(to.getFullYear(), to.getMonth(), to.getDate()).getTime();
  const span = Math.round((toMs - fromMs) / 86400000) + 1;
  return Math.max(1, Math.min(365, span));
}

function parseTab(raw: string | null): ReaderTab {
  return raw === 'crm' ? 'crm' : 'ranks';
}

export function AdminReaderRanksPage() {
  const { isMock } = useApp();
  const [searchParams, setSearchParams] = useSearchParams();
  const tab = parseTab(searchParams.get('tab'));

  const [rows, setRows] = useState<ReaderRankDefRow[]>([]);
  const [edit, setEdit] = useState<ReaderRankDefRow | null>(null);
  const [busy, setBusy] = useState(false);

  const [kind, setKind] = useState<ReaderCrmCohortKind>('inactive');
  const [dayRange, setDayRange] = useState<DateRangeValue>(() => lookbackRange(DEFAULT_LOOKBACK_DAYS));
  const [minGold, setMinGold] = useState(100);
  const [q, setQ] = useState('');
  const [crmRows, setCrmRows] = useState<ReaderCrmCohortRow[]>([]);
  const [crmBusy, setCrmBusy] = useState(false);

  const days = useMemo(() => rangeToDays(dayRange), [dayRange]);

  function setTab(next: ReaderTab) {
    setSearchParams(next === 'ranks' ? {} : { tab: next }, { replace: true });
  }

  async function loadRanks() {
    if (!api.adminListReaderRankDefs) {
      toast.error('API ยศนักอ่านยังไม่พร้อม — รัน migration 0071');
      return;
    }
    try {
      setRows(await api.adminListReaderRankDefs());
    } catch (e) {
      toast.error(errMessage(e));
    }
  }

  async function loadCrm() {
    if (!api.adminListReaderCrmCohort) {
      toast.error('API CRM ยังไม่พร้อม — รัน migration 0068');
      return;
    }
    setCrmBusy(true);
    try {
      setCrmRows(await api.adminListReaderCrmCohort(kind, days, 200, minGold));
    } catch (e) {
      toast.error(errMessage(e));
    } finally {
      setCrmBusy(false);
    }
  }

  useEffect(() => {
    void loadRanks();
  }, []);

  useEffect(() => {
    if (tab !== 'crm') return;
    void loadCrm();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reload on cohort filters
  }, [tab, kind, days, minGold]);

  const filteredCrm = useMemo(() => {
    const hay = q.trim().toLowerCase();
    if (!hay) return crmRows;
    return crmRows.filter((r) =>
      `${r.email} ${r.display_name} ${(r.crm_tags || []).join(' ')}`.toLowerCase().includes(hay),
    );
  }, [crmRows, q]);

  function openEdit(row: ReaderRankDefRow) {
    setEdit({ ...row, bonus_percent: Number(row.bonus_percent ?? 0) });
  }

  function closeEdit() {
    setEdit(null);
  }

  async function save() {
    if (!edit || !api.adminUpsertReaderRankDef) return;
    if (!edit.label.trim()) {
      toast.error('กรอกชื่อยศ');
      return;
    }
    if (edit.min_lifetime < 0 || edit.min_cycles < 0) {
      toast.error('เป้าต้องไม่ติดลบ');
      return;
    }
    const bonus = Number(edit.bonus_percent);
    if (!(bonus >= 0) || bonus > 100 || !Number.isFinite(bonus)) {
      toast.error('โบนัสยศต้องอยู่ระหว่าง 0–100%');
      return;
    }
    setBusy(true);
    try {
      const saved = await api.adminUpsertReaderRankDef({
        id: edit.id,
        label: edit.label.trim(),
        min_lifetime: edit.min_lifetime,
        min_cycles: edit.min_cycles,
        frame: edit.frame,
        sort_order: edit.sort_order,
        bonus_percent: Math.round(bonus * 100) / 100,
      });
      const n = saved.refreshed_profiles;
      toast.ok(
        n != null
          ? `บันทึก ${saved.label} · รีเฟรชกรอบ ${n} คน`
          : `บันทึก ${saved.label}`,
      );
      closeEdit();
      await loadRanks();
    } catch (e) {
      toast.error(errMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="admin-page">
      <AdminPageHeader
        title="ยศนักอ่าน"
        desc="นิยามยศ / กรอบคอมเมนต์ · CRM cohort นักอ่าน"
        action={(
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => void (tab === 'crm' ? loadCrm() : loadRanks())}
          >
            รีเฟรช
          </button>
        )}
      />
      {(isMock || isMockMode) && (
        <MockBanner>
          โหมด mock · ยศใช้ migration 0071 · CRM ใช้ migration 0068
        </MockBanner>
      )}

      <div
        className="admin-topup-tabs"
        role="tablist"
        aria-label="หัวข้อยศนักอ่าน"
        style={{ gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', marginTop: 14, marginBottom: 14 }}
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

      {tab === 'ranks' && (
        <div className="card admin-table-card" style={{ marginBottom: 14 }}>
          <table className="admin-table">
            <thead>
              <tr>
                <th>ยศ</th>
                <th>เป้าเติมสะสม</th>
                <th>เป้าจำนวนรอบ</th>
                <th>โบนัสเติมสะสม</th>
                <th>กรอบคอมเมนต์</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td>
                    <div style={{ fontWeight: 700 }}>{r.label}</div>
                    <div className="muted" style={{ fontSize: 11 }}>{r.id}</div>
                  </td>
                  <td>{r.min_lifetime.toLocaleString()} G</td>
                  <td>{r.min_cycles.toLocaleString()} รอบ</td>
                  <td>{Number(r.bonus_percent ?? 0).toLocaleString()}%</td>
                  <td className="muted">{r.frame}</td>
                  <td style={{ textAlign: 'right' }}>
                    <AdminEditButton onClick={() => openEdit(r)} aria-label={`แก้ไขยศ ${r.label}`} />
                  </td>
                </tr>
              ))}
              {!rows.length && (
                <tr>
                  <td colSpan={6} className="muted" style={{ textAlign: 'center', padding: 24 }}>
                    ยังไม่มีข้อมูลยศ
                  </td>
                </tr>
              )}
            </tbody>
          </table>
          <p className="muted" style={{ fontSize: 12, margin: '12px 4px 0', lineHeight: 1.45 }}>
            เงื่อนไข OR: เติมสะสม ≥ เป้า หรือ ครบรอบหลอด ≥ เป้า · โบนัสยศ (เช่น Bronze 1%) ตั้งได้ต่อยศ · ยศคำนวณอัตโนมัติจากยอดเติม/รอบหลอด
          </p>
        </div>
      )}

      {tab === 'crm' && (
        <>
          <div className="card" style={{ marginBottom: 14 }}>
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'flex-end' }}>
              <label style={{ minWidth: 220 }}>
                <div className="muted" style={{ fontSize: 12, marginBottom: 4 }}>Cohort</div>
                <Select
                  value={kind}
                  options={COHORTS}
                  onChange={setKind}
                  size="sm"
                  aria-label="เลือก cohort"
                />
              </label>
              <div>
                <div className="muted" style={{ fontSize: 12, marginBottom: 4 }}>หน้าต่างวัน</div>
                <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                  <DateRangePicker
                    value={dayRange}
                    onChange={(next) => {
                      if (!next.from && !next.to) {
                        setDayRange(lookbackRange(DEFAULT_LOOKBACK_DAYS));
                        return;
                      }
                      setDayRange(next);
                    }}
                    aria-label="หน้าต่างวันสำหรับ cohort"
                  />
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => setDayRange(lookbackRange(DEFAULT_LOOKBACK_DAYS))}
                    aria-label="รีเซ็ตเป็น 14 วัน"
                    title="รีเซ็ตเป็น 14 วัน"
                  >
                    <IconX size={14} />
                    <span>14 วัน</span>
                  </button>
                </div>
              </div>
              {kind === 'gold_idle' && (
                <label style={{ minWidth: 120 }}>
                  <div className="muted" style={{ fontSize: 12, marginBottom: 4 }}>Gold ขั้นต่ำ</div>
                  <TextInput
                    type="number"
                    min={1}
                    value={String(minGold)}
                    onChange={(e) => setMinGold(Number(e.target.value) || 0)}
                    aria-label="Gold ขั้นต่ำ"
                  />
                </label>
              )}
              <SearchInput
                variant="pill"
                size="sm"
                placeholder="ค้นหาอีเมล / ชื่อ / แท็ก"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                onClear={() => setQ('')}
                aria-label="ค้นหา cohort"
              />
              {crmBusy && <span className="muted" style={{ fontSize: 13 }}>กำลังโหลด…</span>}
            </div>
          </div>

          <div className="card admin-table-card">
            <table className="admin-table">
              <thead>
                <tr>
                  <th>ผู้ใช้</th>
                  <th>สัญญาณ</th>
                  <th>Gold</th>
                  <th>อ่านล่าสุด</th>
                  <th>แท็ก</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {filteredCrm.map((r) => (
                  <tr key={r.user_id}>
                    <td>
                      <div style={{ fontWeight: 600 }}>{r.display_name || r.email}</div>
                      <div className="muted" style={{ fontSize: 12 }}>{r.email}</div>
                      {r.detail && <div className="muted" style={{ fontSize: 11, marginTop: 2 }}>{r.detail}</div>}
                    </td>
                    <td><Badge kind="note">{r.signal}</Badge></td>
                    <td style={{ fontWeight: 700 }}>{r.gold.toLocaleString()}</td>
                    <td className="muted" style={{ fontSize: 12 }}>
                      {r.last_read_at ? r.last_read_at.slice(0, 10) : '—'}
                    </td>
                    <td className="muted" style={{ fontSize: 11 }}>
                      {(r.crm_tags || []).join(', ') || '—'}
                    </td>
                    <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        disabled={crmBusy || !api.adminNotifyReader}
                        onClick={() => void (async () => {
                          if (!api.adminNotifyReader) return;
                          setCrmBusy(true);
                          try {
                            await api.adminNotifyReader(
                              r.user_id,
                              'เรายินดีต้อนรับกลับ',
                              'มีเรื่องใหม่รอคุณอยู่ — แวะมาอ่านต่อได้ทุกเมื่อ',
                            );
                            toast.ok(`ส่งแจ้งเตือนถึง ${r.display_name || r.email}`);
                          } catch (e) {
                            toast.error(errMessage(e));
                          } finally {
                            setCrmBusy(false);
                          }
                        })()}
                      >
                        แจ้งเตือน
                      </button>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        disabled={crmBusy || !api.adminCrmIssueWinbackCode}
                        onClick={() => void (async () => {
                          if (!api.adminCrmIssueWinbackCode) return;
                          setCrmBusy(true);
                          try {
                            const res = await api.adminCrmIssueWinbackCode(r.user_id, 20, 'winback', true);
                            toast.ok(
                              res?.code
                                ? `แจกโค้ด ${res.code} (+${res.gold ?? 20} G)`
                                : 'แจกโค้ด win-back แล้ว',
                            );
                            await loadCrm();
                          } catch (e) {
                            toast.error(errMessage(e));
                          } finally {
                            setCrmBusy(false);
                          }
                        })()}
                      >
                        แจกโค้ด
                      </button>
                    </td>
                  </tr>
                ))}
                {!filteredCrm.length && (
                  <tr><td colSpan={6} className="muted" style={{ padding: 20 }}>ไม่มีใน cohort นี้</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </>
      )}

      <AdminModal
        open={!!edit}
        title={edit ? `แก้ยศ · ${edit.id}` : 'แก้ยศ'}
        onClose={closeEdit}
      >
        {edit && (
          <div className="admin-modal-form" style={{ display: 'grid', gap: 12 }}>
            <div>
              <div className="muted" style={{ fontSize: 12, marginBottom: 4 }}>ชื่อที่แสดง *</div>
              <TextInput
                value={edit.label}
                onChange={(e) => setEdit({ ...edit, label: e.target.value })}
                aria-label="ชื่อยศ"
              />
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
              <div style={{ flex: '1 1 140px' }}>
                <div className="muted" style={{ fontSize: 12, marginBottom: 4 }}>เป้าเติมสะสม (G)</div>
                <TextInput
                  type="number"
                  min={0}
                  step={1}
                  inputMode="decimal"
                  value={String(edit.min_lifetime)}
                  onChange={(e) => setEdit({ ...edit, min_lifetime: Number(e.target.value) || 0 })}
                  aria-label="เป้าเติมสะสม"
                />
              </div>
              <div style={{ flex: '1 1 140px' }}>
                <div className="muted" style={{ fontSize: 12, marginBottom: 4 }}>เป้าจำนวนรอบหลอด</div>
                <TextInput
                  type="number"
                  min={0}
                  step={1}
                  inputMode="numeric"
                  value={String(edit.min_cycles)}
                  onChange={(e) => setEdit({ ...edit, min_cycles: Math.floor(Number(e.target.value) || 0) })}
                  aria-label="เป้าจำนวนรอบ"
                />
              </div>
              <div style={{ flex: '1 1 140px' }}>
                <div className="muted" style={{ fontSize: 12, marginBottom: 4 }}>โบนัสเติมสะสม (%)</div>
                <TextInput
                  type="number"
                  min={0}
                  max={100}
                  step={0.01}
                  inputMode="decimal"
                  value={String(edit.bonus_percent ?? 0)}
                  onChange={(e) => setEdit({ ...edit, bonus_percent: Number(e.target.value) || 0 })}
                  aria-label="โบนัสยศเปอร์เซ็นต์"
                />
              </div>
            </div>
            <div>
              <div className="muted" style={{ fontSize: 12, marginBottom: 4 }}>กรอบคอมเมนต์</div>
              <Select
                value={edit.frame}
                options={FRAME_OPTS}
                onChange={(v) => setEdit({ ...edit, frame: v })}
                aria-label="กรอบคอมเมนต์"
              />
            </div>
            <div className="admin-modal-actions">
              <button type="button" className="btn btn-ghost" onClick={closeEdit}>ยกเลิก</button>
              <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void save()}>
                {busy ? 'กำลังบันทึก…' : 'บันทึก'}
              </button>
            </div>
          </div>
        )}
      </AdminModal>
    </div>
  );
}
