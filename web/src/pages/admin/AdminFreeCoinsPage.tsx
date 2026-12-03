import { useCallback, useEffect, useState } from 'react';
import { Badge } from '../../components/Badge';
import { AdminPageHeader } from '../../components/AdminModal';
import { PageLoading } from '../../components/PageLoading';
import { Select } from '../../components/Select';
import { SearchInput, TextInput } from '../../components/TextInput';
import { toast } from '../../components/Toast';
import type { AdminFreeCoinLotRow, AdminFreeCoinSpendRow, AdminFreeCoinSummary } from '../../lib/api';
import { notifyCode, notifyError } from '../../lib/errors';
import { api } from '../../lib/supabase';

type Tab = 'spends' | 'lots';
type LotFilter = 'all' | 'active' | 'used' | 'expired';

const TABS: Array<{ id: Tab; label: string }> = [
  { id: 'spends', label: 'ใครใช้เหรียญฟรี (ประวัติ)' },
  { id: 'lots', label: 'ล็อตเหรียญที่แจก' },
];

const LOT_FILTERS: Array<{ value: LotFilter; label: string }> = [
  { value: 'all', label: 'ทุกสถานะ' },
  { value: 'active', label: 'ยังใช้ได้' },
  { value: 'used', label: 'ใช้หมดแล้ว' },
  { value: 'expired', label: 'หมดอายุ' },
];

const n = (v: number) => v.toLocaleString('th-TH');
const when = (iso: string) => (iso ? new Date(iso).toLocaleString('th-TH') : '—');

function who(r: { display_name: string; email: string; user_id: string }) {
  return (
    <>
      <div style={{ fontWeight: 600 }}>{r.display_name || r.email || r.user_id.slice(0, 8)}</div>
      <div className="muted" style={{ fontSize: 12 }}>{r.email || '—'}</div>
    </>
  );
}

function lotBadge(status: AdminFreeCoinLotRow['status']) {
  if (status === 'active') return <Badge kind="ok">ยังใช้ได้</Badge>;
  if (status === 'expired') return <Badge kind="danger">หมดอายุ</Badge>;
  return <Badge kind="note">ใช้หมดแล้ว</Badge>;
}

export function AdminFreeCoinsPage() {
  const [summary, setSummary] = useState<AdminFreeCoinSummary | null>(null);
  const [spends, setSpends] = useState<AdminFreeCoinSpendRow[]>([]);
  const [lots, setLots] = useState<AdminFreeCoinLotRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<Tab>('spends');
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [lotFilter, setLotFilter] = useState<LotFilter>('all');
  const [days, setDays] = useState('7');
  const [saving, setSaving] = useState(false);
  const [sweeping, setSweeping] = useState(false);

  const loadAll = useCallback(async () => {
    if (!api.adminFreeCoinSummary || !api.adminListFreeCoinSpends || !api.adminListFreeCoinLots) {
      notifyCode('SYS-015');
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const [s, sp, lt] = await Promise.all([
        api.adminFreeCoinSummary(),
        api.adminListFreeCoinSpends({ limit: 300, search: query }),
        api.adminListFreeCoinLots({ status: lotFilter === 'all' ? '' : lotFilter, limit: 300 }),
      ]);
      setSummary(s);
      setDays(String(s.expiry_days));
      setSpends(sp);
      setLots(lt);
    } catch (e) {
      notifyError(e);
    } finally {
      setLoading(false);
    }
  }, [query, lotFilter]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  async function saveDays() {
    if (!api.adminSetFreeCoinExpiryDays) {
      notifyCode('SYS-015');
      return;
    }
    const v = Math.floor(Number(days));
    if (!Number.isFinite(v) || v < 1 || v > 3650) {
      notifyCode('PAY-312');
      return;
    }
    setSaving(true);
    try {
      await api.adminSetFreeCoinExpiryDays(v);
      toast.ok(`ตั้งวันหมดอายุเหรียญฟรีเป็น ${v} วันแล้ว (ใช้กับโค้ดที่แลกหลังจากนี้)`);
      await loadAll();
    } catch (e) {
      notifyError(e);
    } finally {
      setSaving(false);
    }
  }

  async function sweep() {
    if (!api.adminExpireFreeCoins) {
      notifyCode('SYS-015');
      return;
    }
    setSweeping(true);
    try {
      const cut = await api.adminExpireFreeCoins();
      toast.ok(cut > 0 ? `ตัดเหรียญหมดอายุ ${n(cut)} G ลงบัญชีแล้ว` : 'ไม่มีเหรียญฟรีที่ต้องตัดเพิ่ม');
      await loadAll();
    } catch (e) {
      notifyError(e);
    } finally {
      setSweeping(false);
    }
  }

  return (
    <div className="admin-page">
      <AdminPageHeader
        title="เหรียญฟรี"
        desc="เหรียญที่แจกจากโค้ด Gold · แยกจากการเงินหลัก · ไม่นับเป็นรายได้/กำไร · ใช้ก่อนเหรียญที่เติมเอง · ทิปไม่ได้"
        action={(
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => void loadAll()}>
            รีเฟรช
          </button>
        )}
      />

      {loading && !summary ? (
        <PageLoading label="กำลังโหลดเหรียญฟรี…" />
      ) : (
        <>
          {summary && (
            <>
              <div className="card" style={{ padding: 16, marginBottom: 14 }}>
                <h3 style={{ margin: '0 0 8px', fontSize: 15 }}>วิธีนับกำไร (อ่านก่อน)</h3>
                <ul className="muted" style={{ margin: 0, paddingLeft: 18, fontSize: 13, lineHeight: 1.7 }}>
                  <li>เหรียญฟรีไม่ใช่เงินที่ลูกค้าจ่าย — <strong>ห้ามนับเป็นรายได้หรือกำไร</strong></li>
                  <li>
                    เมื่อลูกค้าใช้เหรียญฟรีซื้อตอน ครีเอเตอร์ยังได้ Diamond ตามระดับตามปกติ
                    ({n(summary.creator_cost_total)} D ที่ผ่านมา) — ส่วนนี้เป็น<strong>เงินจริงที่เราต้องจ่าย</strong> จึง<strong>หักออกจากกำไร</strong>
                  </li>
                  <li>
                    ค่าคอมส่วนของเหรียญฟรี ({n(summary.fee_not_counted_total)}) ไม่ถูกนับเป็นรายได้แพลตฟอร์ม
                    และไม่อยู่ใน platform_revenue
                  </li>
                </ul>
              </div>

              <div className="stat-grid admin-stat-4" style={{ marginBottom: 14 }}>
                <div className="card stat">
                  <div className="lbl">แจกไปแล้ว</div>
                  <div className="val">{n(summary.granted_total)} G</div>
                  <div className="sub">{n(summary.granted_users)} คน · {n(summary.granted_lots)} ล็อต</div>
                </div>
                <div className="card stat">
                  <div className="lbl">ลูกค้าใช้แล้ว</div>
                  <div className="val">{n(summary.spent_total)} G</div>
                  <div className="sub">{n(summary.spent_users)} คน · {n(summary.spent_count)} รายการ</div>
                </div>
                <div className="card stat">
                  <div className="lbl">หมดอายุไปแล้ว</div>
                  <div className="val">{n(summary.expired_total)} G</div>
                  <div className="sub">คงเหลือใช้ได้ {n(summary.outstanding_total)} G</div>
                </div>
                <div className="card stat">
                  <div className="lbl">ต้องหักออกจากกำไร</div>
                  <div className="val">{n(summary.creator_cost_total)} D</div>
                  <div className="sub">กำไรหลังหัก {n(summary.profit_after_free_cost)} (platform_revenue {n(summary.platform_revenue_total)})</div>
                </div>
              </div>

              <div className="card" style={{ padding: 16, marginBottom: 14 }}>
                <div className="row-between" style={{ gap: 12, flexWrap: 'wrap', alignItems: 'flex-end' }}>
                  <div style={{ flex: '1 1 260px' }}>
                    <h3 style={{ margin: 0, fontSize: 15 }}>วันหมดอายุของเหรียญฟรี</h3>
                    <p className="muted" style={{ margin: '4px 0 10px', fontSize: 12 }}>
                      นับจากวันที่ได้รับ · เปลี่ยนแล้วมีผลกับโค้ดที่แลก<strong>หลังจากนี้</strong>เท่านั้น
                      (ล็อตที่แจกไปแล้วคงวันหมดอายุเดิม)
                    </p>
                    <div style={{ display: 'flex', gap: 8, alignItems: 'center', maxWidth: 280 }}>
                      <TextInput
                        type="number"
                        min={1}
                        max={3650}
                        step={1}
                        value={days}
                        onChange={(e) => setDays(e.target.value)}
                        aria-label="จำนวนวันหมดอายุของเหรียญฟรี"
                      />
                      <span className="muted" style={{ whiteSpace: 'nowrap' }}>วัน</span>
                      <button type="button" className="btn btn-primary" disabled={saving} onClick={() => void saveDays()}>
                        {saving ? 'กำลังบันทึก…' : 'บันทึก'}
                      </button>
                    </div>
                  </div>
                  <div>
                    <button type="button" className="btn btn-ghost btn-sm" disabled={sweeping} onClick={() => void sweep()}>
                      {sweeping ? 'กำลังตัด…' : 'ตัดเหรียญหมดอายุลงบัญชีตอนนี้'}
                    </button>
                    <div className="muted" style={{ fontSize: 11, marginTop: 4 }}>
                      เหรียญหมดอายุใช้ไม่ได้ทันทีอยู่แล้ว ปุ่มนี้แค่บันทึกลง ledger
                    </div>
                  </div>
                </div>
              </div>
            </>
          )}

          <div
            className="admin-topup-tabs"
            role="tablist"
            aria-label="หัวข้อเหรียญฟรี"
            style={{ gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', marginBottom: 14 }}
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
                {t.id === 'spends' ? ` (${spends.length})` : ` (${lots.length})`}
              </button>
            ))}
          </div>

          {tab === 'spends' && (
            <>
              <form
                style={{ marginBottom: 12, maxWidth: 420 }}
                onSubmit={(e) => { e.preventDefault(); setQuery(search.trim()); }}
              >
                <SearchInput
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  onClear={() => { setSearch(''); setQuery(''); }}
                  placeholder="ค้นหาอีเมล / ชื่อ / ชื่อเรื่อง / โค้ด แล้วกด Enter"
                  aria-label="ค้นหาประวัติการใช้เหรียญฟรี"
                />
              </form>
              <div className="card admin-table-card">
                <table className="admin-table">
                  <thead>
                    <tr>
                      <th>ผู้ใช้</th>
                      <th>ซื้ออะไร</th>
                      <th style={{ textAlign: 'right' }}>ราคา</th>
                      <th style={{ textAlign: 'right' }}>จ่ายด้วยเหรียญฟรี</th>
                      <th style={{ textAlign: 'right' }}>จ่ายด้วยเหรียญจริง</th>
                      <th>มาจากโค้ด</th>
                      <th style={{ textAlign: 'right' }}>ครีเอเตอร์ได้ (ต้นทุน)</th>
                      <th style={{ textAlign: 'right' }}>ค่าคอม (ไม่นับกำไร)</th>
                      <th>เวลา</th>
                    </tr>
                  </thead>
                  <tbody>
                    {spends.map((r) => (
                      <tr key={r.id}>
                        <td>{who(r)}</td>
                        <td>
                          <div style={{ fontWeight: 600 }}>{r.work_title || '—'}</div>
                          <div className="muted" style={{ fontSize: 12 }}>
                            {r.kind === 'work'
                              ? 'ซื้อทั้งเรื่อง'
                              : `${r.chapter_number != null ? `ตอน ${r.chapter_number} ` : ''}${r.chapter_title}`.trim() || 'ตอน'}
                            {r.kind === 'auto' ? ' · ปลดล็อกอัตโนมัติ' : ''}
                            {r.author_name ? ` · ${r.author_name}` : ''}
                          </div>
                        </td>
                        <td style={{ textAlign: 'right' }}>{n(r.price)}</td>
                        <td style={{ textAlign: 'right', fontWeight: 600 }}>{n(r.free_used)}</td>
                        <td style={{ textAlign: 'right' }}>{n(r.paid_used)}</td>
                        <td style={{ fontSize: 12 }}>
                          {r.allocations.length
                            ? r.allocations.map((a) => `${a.source_ref || 'โค้ด'} ×${n(a.amount)}`).join(', ')
                            : '—'}
                        </td>
                        <td style={{ textAlign: 'right' }}>{n(r.writer_amount)}</td>
                        <td style={{ textAlign: 'right' }}>{n(r.fee_amount)}</td>
                        <td className="muted" style={{ fontSize: 12 }}>{when(r.created_at)}</td>
                      </tr>
                    ))}
                    {!spends.length && (
                      <tr>
                        <td colSpan={9} className="muted" style={{ padding: 20 }}>
                          {query ? 'ไม่พบรายการที่ค้นหา' : 'ยังไม่มีผู้ใช้เหรียญฟรี'}
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </>
          )}

          {tab === 'lots' && (
            <>
              <div style={{ marginBottom: 12, maxWidth: 220 }}>
                <Select
                  value={lotFilter}
                  onChange={setLotFilter}
                  options={LOT_FILTERS}
                  aria-label="กรองสถานะล็อตเหรียญฟรี"
                />
              </div>
              <div className="card admin-table-card">
                <table className="admin-table">
                  <thead>
                    <tr>
                      <th>ผู้ใช้</th>
                      <th>โค้ด</th>
                      <th style={{ textAlign: 'right' }}>แจก</th>
                      <th style={{ textAlign: 'right' }}>ใช้แล้ว</th>
                      <th style={{ textAlign: 'right' }}>หมดอายุ</th>
                      <th style={{ textAlign: 'right' }}>คงเหลือ</th>
                      <th>ได้รับ / หมดอายุ</th>
                      <th>สถานะ</th>
                    </tr>
                  </thead>
                  <tbody>
                    {lots.map((l) => (
                      <tr key={l.id}>
                        <td>{who(l)}</td>
                        <td style={{ fontWeight: 600 }}>{l.source_ref || '—'}</td>
                        <td style={{ textAlign: 'right' }}>{n(l.amount)}</td>
                        <td style={{ textAlign: 'right' }}>{n(l.spent_amount)}</td>
                        <td style={{ textAlign: 'right' }}>{n(l.expired_amount)}</td>
                        <td style={{ textAlign: 'right' }}>{n(l.status === 'active' ? l.remaining : 0)}</td>
                        <td className="muted" style={{ fontSize: 12 }}>
                          {when(l.granted_at)}
                          <div>ถึง {when(l.expires_at)} ({l.expiry_days} วัน)</div>
                        </td>
                        <td>{lotBadge(l.status)}</td>
                      </tr>
                    ))}
                    {!lots.length && (
                      <tr>
                        <td colSpan={8} className="muted" style={{ padding: 20 }}>ยังไม่มีล็อตเหรียญฟรี</td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </>
      )}
    </div>
  );
}
