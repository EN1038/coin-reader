import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { AdminModal, AdminPageHeader } from '../../components/AdminModal';
import { Badge } from '../../components/Badge';
import { MockBanner } from '../../components/MockBanner';
import { PageLoading } from '../../components/PageLoading';
import { TextArea, SearchInput, TextInput } from '../../components/TextInput';
import { toast } from '../../components/Toast';
import { useApp, errMessage } from '../../context/AppContext';
import { api, isMockMode } from '../../lib/supabase';
import type { TopupCycleReportInfo, TopupCycleSettingsInfo, TopupCycleUserRow } from '../../lib/types';

type CycleTab = 'overview' | 'users' | 'settings';

const TABS: { id: CycleTab; label: string }[] = [
  { id: 'overview', label: 'ภาพรวม' },
  { id: 'users', label: 'ผู้ใช้' },
  { id: 'settings', label: 'เกณฑ์' },
];

const SETTINGS_FIELDS: {
  key: keyof TopupCycleSettingsInfo;
  label: string;
  hint: string;
}[] = [
  { key: 'mid_threshold', label: 'เป้ากลาง (G)', hint: 'ถึงแล้วได้โบนัสกลาง' },
  { key: 'mid_bonus', label: 'โบนัสกลาง (G)', hint: 'จ่ายเมื่อถึงเป้ากลาง' },
  { key: 'full_threshold', label: 'เป้าเต็ม (G)', hint: 'ครบรอบหลอด' },
  { key: 'full_bonus', label: 'โบนัสเต็ม (G)', hint: 'จ่ายเมื่อครบรอบ' },
  { key: 'near_window', label: 'หน้าต่างใกล้เป้า (G)', hint: 'สัญญาณ near mid/full' },
  { key: 'assumed_pg_fee_thb', label: 'PG/รอบ (฿)', hint: 'สมมติต้นทุน PG' },
  { key: 'assumed_margin_thb', label: 'มาร์จิ้น/รอบ (฿)', hint: 'สมมติกำไรต่อรอบ' },
  { key: 'standard_commission_bps', label: 'คอมปกติ (bps)', hint: '1500 = 15%' },
];

function signalLabel(signal: string) {
  if (signal === 'near_mid') return 'ใกล้เป้ากลาง';
  if (signal === 'near_full') return 'ใกล้เป้าเต็ม';
  return signal;
}

function CycleProgressBar({
  progress,
  mid,
  full,
  midAwarded,
}: {
  progress: number;
  mid: number;
  full: number;
  midAwarded: boolean;
}) {
  const pct = full > 0 ? Math.min(100, Math.round((progress / full) * 100)) : 0;
  const midPct = full > 0 ? Math.min(100, Math.round((mid / full) * 100)) : 50;
  return (
    <div style={{ minWidth: 120, maxWidth: 180 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, marginBottom: 4 }}>
        <span style={{ fontWeight: 700, fontSize: 13 }}>{progress.toLocaleString()} / {full.toLocaleString()}</span>
        <span className="muted" style={{ fontSize: 11 }}>{pct}%</span>
      </div>
      <div
        style={{
          position: 'relative',
          height: 8,
          borderRadius: 999,
          background: 'var(--surface-2, var(--bg))',
          overflow: 'hidden',
        }}
        aria-label={`หลอด ${progress} จาก ${full}`}
      >
        <div
          style={{
            width: `${pct}%`,
            height: '100%',
            borderRadius: 999,
            background: midAwarded
              ? 'color-mix(in srgb, var(--primary) 85%, #22c55e)'
              : 'var(--primary)',
            transition: 'width 200ms ease',
          }}
        />
        <span
          title={`เป้ากลาง ${mid}`}
          style={{
            position: 'absolute',
            left: `${midPct}%`,
            top: -2,
            bottom: -2,
            width: 2,
            marginLeft: -1,
            background: 'color-mix(in srgb, var(--text) 45%, transparent)',
          }}
        />
      </div>
      <div className="muted" style={{ fontSize: 11, marginTop: 4 }}>
        {midAwarded ? 'ได้โบนัสกลางแล้ว' : `กลางที่ ${mid.toLocaleString()}`}
      </div>
    </div>
  );
}

export function AdminTopupCyclePage() {
  const { isMock } = useApp();
  const [tab, setTab] = useState<CycleTab>('overview');
  const [loading, setLoading] = useState(true);
  const [report, setReport] = useState<TopupCycleReportInfo | null>(null);
  const [rows, setRows] = useState<TopupCycleUserRow[]>([]);
  const [near, setNear] = useState<Array<{
    user_id: string;
    display_name: string;
    email: string;
    progress: number;
    mid_awarded?: boolean;
    signal: string;
  }>>([]);
  const [q, setQ] = useState('');
  const [settings, setSettings] = useState<TopupCycleSettingsInfo | null>(null);
  const [busy, setBusy] = useState(false);
  const [resetTarget, setResetTarget] = useState<TopupCycleUserRow | null>(null);
  const [resetReason, setResetReason] = useState('');
  const [resetBusy, setResetBusy] = useState(false);

  const mid = settings?.mid_threshold ?? report?.settings.mid_threshold ?? 500;
  const full = settings?.full_threshold ?? report?.settings.full_threshold ?? 1000;

  async function load() {
    try {
      const [r, list, n] = await Promise.all([
        api.adminTopupCycleReport?.() ?? Promise.resolve(null),
        api.adminListTopupCycles?.(100) ?? Promise.resolve([]),
        api.adminListNearTopupThreshold?.('any') ?? Promise.resolve([]),
      ]);
      setReport(r);
      setRows(list);
      setNear(n);
      if (r) setSettings({ ...r.settings });
    } catch (e) {
      toast.error(errMessage(e));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  async function saveSettings() {
    if (!api.adminUpdateTopupCycleSettings || !settings) return;
    if (settings.full_threshold <= settings.mid_threshold) {
      toast.error('เป้าเต็มต้องมากกว่าเป้ากลาง');
      return;
    }
    if (settings.mid_threshold < 0 || settings.full_threshold < 1) {
      toast.error('เป้าต้องไม่ติดลบ');
      return;
    }
    setBusy(true);
    try {
      const next = await api.adminUpdateTopupCycleSettings(settings);
      setSettings(next);
      toast.ok('บันทึกเกณฑ์หลอดแล้ว');
      await load();
    } catch (e) {
      toast.error(errMessage(e));
    } finally {
      setBusy(false);
    }
  }

  function openReset(row: TopupCycleUserRow) {
    setResetTarget(row);
    setResetReason('');
  }

  function closeReset() {
    setResetTarget(null);
    setResetReason('');
  }

  async function confirmReset() {
    if (!resetTarget || !api.adminResetTopupCycle) return;
    if (resetReason.trim().length < 5) {
      toast.error('เหตุผลอย่างน้อย 5 ตัวอักษ');
      return;
    }
    setResetBusy(true);
    try {
      await api.adminResetTopupCycle(resetTarget.user_id, resetReason.trim());
      toast.ok(`รีเซ็ตหลอด · ${resetTarget.display_name || resetTarget.email}`);
      closeReset();
      await load();
    } catch (e) {
      toast.error(errMessage(e));
    } finally {
      setResetBusy(false);
    }
  }

  const filtered = useMemo(() => {
    const hay = q.trim().toLowerCase();
    if (!hay) return rows;
    return rows.filter((r) =>
      `${r.email} ${r.display_name} ${r.rank_id}`.toLowerCase().includes(hay),
    );
  }, [rows, q]);

  if (loading) {
    return (
      <div className="admin-page">
        <AdminPageHeader title="หลอดโบนัสเติม" desc="กำลังโหลด…" />
        <PageLoading label="กำลังโหลดหลอดโบนัส…" />
      </div>
    );
  }

  return (
    <div className="admin-page">
      <AdminPageHeader
        title="หลอดโบนัสเติม"
        desc={`ดีลพิเศษ · กลาง ${mid.toLocaleString()}G / +${settings?.mid_bonus ?? report?.settings.mid_bonus ?? 5} · เต็ม ${full.toLocaleString()}G / +${settings?.full_bonus ?? report?.settings.full_bonus ?? 20}`}
        action={(
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => void load()}>
            รีเฟรช
          </button>
        )}
      />
      {(isMock || isMockMode) && (
        <MockBanner>โหมด mock · หลอดดีลพิเศษในหน่วยความจำ · เกณฑ์มาร์จิ้นเป็นตัวเลขสมมติ</MockBanner>
      )}

      <div
        className="admin-topup-tabs"
        role="tablist"
        aria-label="หัวข้อหลอดโบนัส"
        style={{ gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', marginTop: 14, marginBottom: 14 }}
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
            {t.id === 'users' ? ` (${rows.length})` : ''}
            {t.id === 'overview' && near.length > 0 ? ` · ใกล้เป้า ${near.length}` : ''}
          </button>
        ))}
      </div>

      {tab === 'overview' && (
        <>
          {report ? (
            <div className="stat-grid admin-stat-4" style={{ marginBottom: 14 }}>
              <div className="card stat">
                <div className="lbl">รอบครบเต็ม</div>
                <div className="val">{report.cycles_completed_total.toLocaleString('th-TH')}</div>
                <div className="sub">cycles completed</div>
              </div>
              <div className="card stat">
                <div className="lbl">โบนัสจ่ายสะสม</div>
                <div className="val">{report.lifetime_bonus_gold_total.toLocaleString('th-TH')} G</div>
                <div className="sub">mid + full รวม</div>
              </div>
              <div className="card stat">
                <div className="lbl">มาร์จิ้นสมมติ</div>
                <div className="val">฿{report.assumed_margin_total_thb.toLocaleString('th-TH')}</div>
                <div className="sub">PG ฿{report.assumed_pg_fee_total_thb.toLocaleString('th-TH')}</div>
              </div>
              <div className="card stat">
                <div className="lbl">ดีลพิเศษ / ปกติ</div>
                <div className="val">{report.special_deal_users} / {report.standard_deal_users}</div>
                <div className="sub">ปกติคอม {(report.standard_commission_bps / 100).toFixed(0)}%</div>
              </div>
            </div>
          ) : (
            <div className="card" style={{ marginBottom: 14, padding: 16 }}>
              <p className="muted" style={{ margin: 0 }}>ยังไม่มีรายงานหลอด</p>
            </div>
          )}

          <div className="card admin-table-card" style={{ marginBottom: 14 }}>
            <div className="row-between" style={{ marginBottom: 12, gap: 10, flexWrap: 'wrap' }}>
              <div>
                <h3 style={{ margin: 0, fontSize: 15 }}>ใกล้ครบเป้า</h3>
                <p className="muted" style={{ margin: '4px 0 0', fontSize: 12 }}>
                  ผู้ใช้ดีลพิเศษที่อยู่ในหน้าต่างใกล้ mid / full
                </p>
              </div>
              <Link to="/admin/reader-ranks?tab=crm" className="btn btn-ghost btn-sm">
                เปิด CRM
              </Link>
            </div>
            <table className="admin-table">
              <thead>
                <tr>
                  <th>ผู้ใช้</th>
                  <th>สัญญาณ</th>
                  <th>หลอด</th>
                </tr>
              </thead>
              <tbody>
                {near.map((n) => (
                  <tr key={n.user_id}>
                    <td>
                      <div style={{ fontWeight: 600 }}>{n.display_name || n.email}</div>
                      <div className="muted" style={{ fontSize: 12 }}>{n.email}</div>
                    </td>
                    <td>
                      <Badge kind={n.signal === 'near_full' ? 'ok' : 'note'}>
                        {signalLabel(n.signal)}
                      </Badge>
                    </td>
                    <td>
                      <CycleProgressBar
                        progress={n.progress}
                        mid={mid}
                        full={full}
                        midAwarded={Boolean(n.mid_awarded)}
                      />
                    </td>
                  </tr>
                ))}
                {!near.length && (
                  <tr>
                    <td colSpan={3} className="muted" style={{ padding: 20 }}>ไม่มีใครใกล้เป้าตอนนี้</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </>
      )}

      {tab === 'users' && (
        <div className="card admin-table-card" style={{ marginBottom: 14 }}>
          <div className="row-between" style={{ marginBottom: 12, gap: 10, flexWrap: 'wrap' }}>
            <SearchInput
              variant="pill"
              size="sm"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              onClear={() => setQ('')}
              placeholder="ค้นหาชื่อ / อีเมล / ยศ…"
              aria-label="ค้นหาผู้ใช้หลอด"
              shellClassName="admin-users-search"
            />
            <span className="muted" style={{ fontSize: 12 }}>{filtered.length} รายการ</span>
          </div>
          <table className="admin-table">
            <thead>
              <tr>
                <th>ผู้ใช้</th>
                <th>ดีล</th>
                <th>หลอด</th>
                <th>เติมสะสม</th>
                <th>โบนัส</th>
                <th>รอบ</th>
                <th>ยศ</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {filtered.map((r) => (
                <tr key={r.user_id}>
                  <td>
                    <div style={{ fontWeight: 600 }}>{r.display_name || '—'}</div>
                    <div className="muted" style={{ fontSize: 12 }}>{r.email}</div>
                  </td>
                  <td>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      disabled={busy || !api.adminSetTopupDeal}
                      title="สลับดีลพิเศษ / ปกติ"
                      onClick={() => void (async () => {
                        if (!api.adminSetTopupDeal) return;
                        const next = r.topup_deal === 'special' ? 'standard' : 'special';
                        setBusy(true);
                        try {
                          await api.adminSetTopupDeal(r.user_id, next);
                          toast.ok(`ตั้งดีลเป็น ${next === 'special' ? 'พิเศษ' : 'ปกติ'}`);
                          await load();
                        } catch (e) {
                          toast.error(errMessage(e));
                        } finally {
                          setBusy(false);
                        }
                      })()}
                    >
                      <Badge kind={r.topup_deal === 'special' ? 'ok' : 'note'}>
                        {r.topup_deal === 'special' ? 'พิเศษ' : 'ปกติ'}
                      </Badge>
                    </button>
                  </td>
                  <td>
                    <CycleProgressBar
                      progress={r.progress}
                      mid={mid}
                      full={full}
                      midAwarded={r.mid_awarded}
                    />
                  </td>
                  <td>{r.lifetime_topup.toLocaleString()}</td>
                  <td>{r.lifetime_bonus_gold.toLocaleString()}</td>
                  <td>{r.cycles_completed}</td>
                  <td className="muted">{r.rank_id}</td>
                  <td style={{ textAlign: 'right' }}>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => openReset(r)}
                    >
                      รีเซ็ตหลอด
                    </button>
                  </td>
                </tr>
              ))}
              {!filtered.length && (
                <tr>
                  <td colSpan={8} className="muted" style={{ padding: 20 }}>ยังไม่มีข้อมูลหลอด</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'settings' && settings && (
        <div className="card" style={{ marginBottom: 14, padding: 16 }}>
          <h3 style={{ margin: '0 0 4px', fontSize: 15 }}>จูนเกณฑ์หลอด</h3>
          <p className="muted" style={{ margin: '0 0 14px', fontSize: 12, lineHeight: 1.45 }}>
            เป้าเต็มต้องมากกว่าเป้ากลาง · มาร์จิ้น/PG เป็นตัวเลขสมมติสำหรับรายงาน ไม่ตัดเงินจริง
          </p>
          <div
            style={{
              display: 'grid',
              gap: 12,
              gridTemplateColumns: 'repeat(auto-fill, minmax(180px, 1fr))',
            }}
          >
            {SETTINGS_FIELDS.map(({ key, label, hint }) => (
              <div key={key}>
                <div className="muted" style={{ fontSize: 12, marginBottom: 4 }}>{label}</div>
                <TextInput
                  type="number"
                  value={String(settings[key])}
                  onChange={(e) => setSettings({ ...settings, [key]: Number(e.target.value) })}
                  aria-label={label}
                />
                <div className="muted" style={{ fontSize: 11, marginTop: 4 }}>{hint}</div>
              </div>
            ))}
          </div>
          <div style={{ display: 'flex', gap: 8, marginTop: 16, flexWrap: 'wrap' }}>
            <button
              type="button"
              className="btn btn-primary"
              disabled={busy}
              onClick={() => void saveSettings()}
            >
              {busy ? 'กำลังบันทึก…' : 'บันทึกเกณฑ์'}
            </button>
            {report && (
              <button
                type="button"
                className="btn btn-ghost"
                disabled={busy}
                onClick={() => setSettings({ ...report.settings })}
              >
                คืนค่าจากรายงาน
              </button>
            )}
          </div>
        </div>
      )}

      <AdminModal
        open={!!resetTarget}
        title={resetTarget ? `รีเซ็ตหลอด · ${resetTarget.display_name || resetTarget.email}` : 'รีเซ็ตหลอด'}
        onClose={closeReset}
      >
        {resetTarget && (
          <div className="admin-modal-form" style={{ display: 'grid', gap: 12 }}>
            <p className="muted" style={{ margin: 0, fontSize: 13, lineHeight: 1.45 }}>
              หลอดปัจจุบัน {resetTarget.progress.toLocaleString()} / {full.toLocaleString()}
              {resetTarget.mid_awarded ? ' · ได้ mid แล้ว' : ''} · รอบครบ {resetTarget.cycles_completed}
            </p>
            <div>
              <div className="muted" style={{ fontSize: 12, marginBottom: 4 }}>เหตุผล *</div>
              <TextArea
                value={resetReason}
                onChange={(e) => setResetReason(e.target.value)}
                rows={3}
                placeholder="อย่างน้อย 5 ตัวอักษ เช่น ทดสอบ / เคลียร์หลอดผิดพลาด"
                aria-label="เหตุผลรีเซ็ตหลอด"
              />
            </div>
            <div className="admin-modal-actions">
              <button type="button" className="btn btn-ghost" onClick={closeReset}>ยกเลิก</button>
              <button
                type="button"
                className="btn btn-danger"
                disabled={resetBusy}
                onClick={() => void confirmReset()}
              >
                {resetBusy ? 'กำลังรีเซ็ต…' : 'ยืนยันรีเซ็ต'}
              </button>
            </div>
          </div>
        )}
      </AdminModal>
    </div>
  );
}
