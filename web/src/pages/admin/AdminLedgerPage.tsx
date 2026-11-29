import { useEffect, useState } from 'react';
import { Badge } from '../../components/Badge';
import { AdminPageHeader } from '../../components/AdminModal';
import { useApp } from '../../context/AppContext';
import { mockDb } from '../../lib/mock/store';
import { api, isMockMode } from '../../lib/supabase';
import type { LedgerEntry } from '../../lib/types';

export function AdminLedgerPage() {
  const { isMock } = useApp();
  const useMock = isMock || isMockMode;
  const [ledger, setLedger] = useState<LedgerEntry[]>([]);

  useEffect(() => {
    if (useMock) {
      setLedger([...mockDb.getState().ledger]);
      return;
    }
    // Soft-launch: no global admin ledger RPC yet — show empty (not mock seed)
    setLedger([]);
    void api;
  }, [useMock]);

  return (
    <div className="admin-page">
      <AdminPageHeader
        title="ธุรกรรม Gold"
        desc={useMock
          ? 'อ่านจาก mock store'
          : 'โหมดจริง · ยังไม่รวม ledger ทั้งระบบ (ไม่แสดงข้อมูล mock)'}
      />
      <div className="card admin-table-card">
        <table className="admin-table">
          <thead>
            <tr>
              <th>รายการ</th>
              <th>ชนิด</th>
              <th>เวลา</th>
              <th style={{ textAlign: 'right' }}>จำนวน</th>
            </tr>
          </thead>
          <tbody>
            {ledger.map((e) => (
              <tr key={e.id}>
                <td>
                  <div style={{ fontWeight: 600 }}>{e.label}</div>
                  <div className="muted" style={{ fontSize: 11 }}>{e.transaction_id}</div>
                </td>
                <td><Badge kind="ex">{e.kind}</Badge></td>
                <td className="muted" style={{ fontSize: 12 }}>{new Date(e.created_at).toLocaleString('th-TH')}</td>
                <td style={{ textAlign: 'right', fontWeight: 700, color: e.amount >= 0 ? 'var(--ok)' : 'var(--danger)' }}>
                  {e.amount >= 0 ? '+' : ''}{e.amount}
                </td>
              </tr>
            ))}
            {!ledger.length && (
              <tr><td colSpan={4} className="muted" style={{ padding: 20 }}>ว่าง</td></tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
