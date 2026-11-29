import { useEffect, useMemo, useState } from 'react';
import { Badge } from '../../components/Badge';
import { AdminPageHeader } from '../../components/AdminModal';
import { PillMenu } from '../../components/PillMenu';
import { PageLoading } from '../../components/PageLoading';
import { SearchInput } from '../../components/TextInput';
import { toast } from '../../components/Toast';
import { useApp, errMessage } from '../../context/AppContext';
import type { AdminLedgerRow } from '../../lib/api';
import { api, isMockMode } from '../../lib/supabase';

type AccountFilter = 'all' | 'wallet' | 'writer_payable' | 'platform_revenue' | 'other';

const ACCOUNT_OPTS: { value: AccountFilter; label: string }[] = [
  { value: 'all', label: 'ทุกบัญชี' },
  { value: 'wallet', label: 'wallet (Gold)' },
  { value: 'writer_payable', label: 'writer_payable' },
  { value: 'platform_revenue', label: 'platform_revenue' },
  { value: 'other', label: 'อื่น ๆ' },
];

export function AdminLedgerPage() {
  const { isMock } = useApp();
  const [rows, setRows] = useState<AdminLedgerRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [account, setAccount] = useState<AccountFilter>('all');
  const [q, setQ] = useState('');

  async function load() {
    if (!api.adminListLedger) {
      toast.error('API ledger ยังไม่พร้อม — รัน migration 0079');
      setRows([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      setRows(await api.adminListLedger(200));
    } catch (e) {
      setRows([]);
      toast.error(errMessage(e));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  const filtered = useMemo(() => {
    let list = rows;
    if (account === 'other') {
      list = list.filter((r) => !['wallet', 'writer_payable', 'platform_revenue'].includes(r.account));
    } else if (account !== 'all') {
      list = list.filter((r) => r.account === account);
    }
    const hay = q.trim().toLowerCase();
    if (!hay) return list;
    return list.filter((r) =>
      `${r.label} ${r.kind} ${r.email} ${r.display_name} ${r.author_name} ${r.transaction_id}`
        .toLowerCase()
        .includes(hay),
    );
  }, [rows, account, q]);

  if (loading) {
    return (
      <div className="admin-page">
        <AdminPageHeader title="ธุรกรรม Gold" desc="กำลังโหลด…" />
        <PageLoading label="กำลังโหลด ledger…" />
      </div>
    );
  }

  return (
    <div className="admin-page">
      <AdminPageHeader
        title="ธุรกรรมเหรียญ"
        desc={isMock || isMockMode
          ? 'mock store · รายการ ledger จำลอง'
          : 'จาก coin_ledger + ledger_transactions จริง'}
        action={(
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => void load()}>
            รีเฟรช
          </button>
        )}
      />
      <div className="admin-toolbar" style={{ marginBottom: 12 }}>
        <PillMenu value={account} options={ACCOUNT_OPTS} onChange={setAccount} ariaLabel="กรองบัญชี" />
        <SearchInput
          variant="pill"
          size="sm"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onClear={() => setQ('')}
          placeholder="ค้นหา label / อีเมล / tx…"
          aria-label="ค้นหา ledger"
        />
        <span className="muted" style={{ fontSize: 12 }}>{filtered.length} รายการ</span>
      </div>
      <div className="card admin-table-card">
        <table className="admin-table">
          <thead>
            <tr>
              <th>รายการ</th>
              <th>บัญชี</th>
              <th>ชนิด</th>
              <th>ผู้เกี่ยวข้อง</th>
              <th>เวลา</th>
              <th style={{ textAlign: 'right' }}>จำนวน</th>
            </tr>
          </thead>
          <tbody>
            {filtered.map((e) => (
              <tr key={`${e.id}-${e.account}`}>
                <td>
                  <div style={{ fontWeight: 600 }}>{e.label}</div>
                  <div className="muted" style={{ fontSize: 11 }}>{e.transaction_id.slice(0, 8)}…</div>
                </td>
                <td className="muted" style={{ fontSize: 12 }}>{e.account}</td>
                <td><Badge kind="ex">{e.kind}</Badge></td>
                <td className="muted" style={{ fontSize: 12 }}>
                  {e.display_name || e.email || e.author_name || '—'}
                </td>
                <td className="muted" style={{ fontSize: 12 }}>
                  {e.created_at ? new Date(e.created_at).toLocaleString('th-TH') : '—'}
                </td>
                <td style={{
                  textAlign: 'right',
                  fontWeight: 700,
                  color: e.amount >= 0 ? 'var(--ok)' : 'var(--danger)',
                }}
                >
                  {e.amount >= 0 ? '+' : ''}{e.amount.toLocaleString('th-TH')}
                  {' '}
                  <span className="muted" style={{ fontWeight: 500, fontSize: 11 }}>
                    {e.currency === 'diamond' ? 'D' : 'G'}
                  </span>
                </td>
              </tr>
            ))}
            {!filtered.length && (
              <tr><td colSpan={6} className="muted" style={{ padding: 20 }}>ยังไม่มีรายการ</td></tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
