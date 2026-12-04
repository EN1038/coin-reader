import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Badge } from '../../components/Badge';
import { AdminPageHeader } from '../../components/AdminModal';
import { PillMenu } from '../../components/PillMenu';
import { MockBanner } from '../../components/MockBanner';
import { useApp } from '../../context/AppContext';
import type { AdminPayoutAccountReveal, AdminPayoutIdentityRow, AdminPayoutRow, PayoutPlatformSettings } from '../../lib/api';
import { api, isMockMode } from '../../lib/supabase';
import { formatBaht, payoutBaht } from '../../lib/payoutMoney';
import { TextInput } from '../../components/TextInput';
import { toast } from '../../components/Toast';
import { appErr, notifyError, notifyCode } from '../../lib/errors';

type PayoutFilter = 'all' | 'pending' | 'approved' | 'rejected' | 'paid';

const OPTIONS: { value: PayoutFilter; label: string }[] = [
  { value: 'all', label: 'ทุกสถานะ' },
  { value: 'pending', label: 'pending' },
  { value: 'approved', label: 'approved' },
  { value: 'rejected', label: 'rejected' },
  { value: 'paid', label: 'paid' },
];

export function AdminPayoutsPage() {
  const { isMock } = useApp();
  const [status, setStatus] = useState<PayoutFilter>('all');
  const [list, setList] = useState<AdminPayoutRow[]>([]);
  const [note, setNote] = useState('แอดมินตรวจและดำเนินการถอน (soft-launch · ไม่โอนธนาคารจริง)');
  const [busy, setBusy] = useState('');
  const [plat, setPlat] = useState<PayoutPlatformSettings | null>(null);
  // ค่าเริ่มต้นว่างทั้งหมด — เติมจากฐานข้อมูลตอนโหลด (กันบันทึกทับด้วยค่าเดาก่อนโหลดเสร็จ)
  const [minText, setMinText] = useState('');
  const [feeText, setFeeText] = useState('');
  const [holdText, setHoldText] = useState('');
  const [rateText, setRateText] = useState('');
  const [bahtText, setBahtText] = useState('');
  const [cryptoMinText, setCryptoMinText] = useState('');
  const [settingsBusy, setSettingsBusy] = useState(false);
  const [identityQueue, setIdentityQueue] = useState<AdminPayoutIdentityRow[]>([]);

  async function loadIdentityQueue() {
    if (!api.adminListPayoutIdentities) return;
    try {
      setIdentityQueue(await api.adminListPayoutIdentities('pending'));
    } catch (e) {
      notifyError(e);
    }
  }

  async function loadSettings() {
    if (!api.adminGetPayoutPlatformSettings) return;
    try {
      const s = await api.adminGetPayoutPlatformSettings();
      setPlat(s);
      setMinText(String(s.minimum_payout));
      setFeeText(String(s.payout_extra_fee));
      setHoldText(String(s.hold_days ?? 0));
      setRateText(String(s.diamond_to_gold_rate));
      setBahtText(String(s.diamond_to_baht_rate));
      setCryptoMinText(String(s.crypto_minimum_payout));
    } catch (e) {
      notifyError(e);
    }
  }

  async function load() {
    if (!api.listPayouts) {
      notifyCode('SYS-015');
      return;
    }
    try {
      setList(await api.listPayouts(status));
    } catch (e) {
      notifyError(e);
    }
  }

  useEffect(() => {
    void load();
  }, [status]);

  useEffect(() => {
    void loadSettings();
    void loadIdentityQueue();
  }, []);

  const filtered = useMemo(() => list, [list]);

  async function saveSettings() {
    if (!api.adminUpdatePayoutPlatformSettings) {
      notifyCode('SYS-015');
      return;
    }
    const minimum_payout = Math.round(Number(minText) * 100) / 100;
    const payout_extra_fee = Math.round(Number(feeText) * 100) / 100;
    const hold_days = Math.floor(Number(holdText));
    const diamond_to_gold_rate = Math.round(Number(rateText) * 1e6) / 1e6;
    if (!(minimum_payout >= 0.01) || !Number.isFinite(minimum_payout)) {
      notifyCode('VAL-136');
      return;
    }
    if (!(payout_extra_fee >= 0) || !Number.isFinite(payout_extra_fee)) {
      notifyCode('VAL-137');
      return;
    }
    if (!Number.isFinite(hold_days) || hold_days < 0 || hold_days > 365) {
      notifyCode('VAL-138');
      return;
    }
    if (!(diamond_to_gold_rate > 0) || diamond_to_gold_rate > 1000 || !Number.isFinite(diamond_to_gold_rate)) {
      notifyCode('VAL-139');
      return;
    }
    const diamond_to_baht_rate = Math.round(Number(bahtText) * 1e6) / 1e6;
    if (!(diamond_to_baht_rate > 0) || diamond_to_baht_rate > 100000 || !Number.isFinite(diamond_to_baht_rate)) {
      notifyCode('VAL-209');
      return;
    }
    const crypto_minimum_payout = Math.round(Number(cryptoMinText) * 100) / 100;
    if (!(crypto_minimum_payout >= 0.01) || !Number.isFinite(crypto_minimum_payout)) {
      notifyCode('VAL-210');
      return;
    }
    setSettingsBusy(true);
    try {
      const saved = await api.adminUpdatePayoutPlatformSettings({
        minimum_payout,
        payout_extra_fee,
        hold_days,
        diamond_to_gold_rate,
        diamond_to_baht_rate,
        crypto_minimum_payout,
      });
      setPlat(saved);
      setMinText(String(saved.minimum_payout));
      setFeeText(String(saved.payout_extra_fee));
      setHoldText(String(saved.hold_days));
      setRateText(String(saved.diamond_to_gold_rate));
      setBahtText(String(saved.diamond_to_baht_rate));
      setCryptoMinText(String(saved.crypto_minimum_payout));
      toast.ok(
        `บันทึก · ขั้นต่ำ ${saved.minimum_payout} · คริปโต ${saved.crypto_minimum_payout} · fee ${saved.payout_extra_fee} · hold ${saved.hold_days} วัน · D→G ${saved.diamond_to_gold_rate} · D→฿ ${saved.diamond_to_baht_rate}`,
      );
    } catch (e) {
      notifyError(e);
    } finally {
      setSettingsBusy(false);
    }
  }

  /** ข้อมูลโอนเต็มที่แอดมินเปิดดูแล้ว (เก็บในหน่วยความจำหน้านี้เท่านั้น) */
  const [revealed, setRevealed] = useState<Record<string, AdminPayoutAccountReveal>>({});
  const [revealBusy, setRevealBusy] = useState('');

  async function reveal(id: string) {
    if (!api.adminRevealPayoutAccount) {
      notifyCode('SYS-015');
      return;
    }
    setRevealBusy(id);
    try {
      const r = await api.adminRevealPayoutAccount(id);
      setRevealed((prev) => ({ ...prev, [id]: r }));
    } catch (e) {
      notifyError(e);
    } finally {
      setRevealBusy('');
    }
  }

  async function copyText(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      toast.ok('คัดลอกแล้ว');
    } catch {
      toast.info('คัดลอกไม่สำเร็จ — เลือกข้อความแล้วคัดลอกเอง');
    }
  }

  async function openBankBook(path: string) {
    if (!api.adminPayoutDocUrl) {
      notifyCode('SYS-015');
      return;
    }
    try {
      const url = await api.adminPayoutDocUrl(path);
      if (url) window.open(url, '_blank', 'noopener,noreferrer');
    } catch (e) {
      notifyError(e);
    }
  }

  async function act(id: string, kind: 'approve' | 'reject' | 'pay' | 'verify', bankDocId?: string) {
    setBusy(id + kind);
    try {
      const n = note.trim() || 'แอดมินดำเนินการ';
      if (kind === 'approve') {
        await api.reviewPayout?.(id, 'approved', n);
        toast.ok('อนุมัติแล้ว');
      } else if (kind === 'reject') {
        await api.reviewPayout?.(id, 'rejected', n);
        toast.ok('ปฏิเสธแล้ว');
      } else if (kind === 'pay') {
        if (!api.markPayoutPaid) throw appErr('SYS-015');
        await api.markPayoutPaid(id, n);
        toast.ok('บันทึกว่าจ่ายแล้ว');
      } else if (kind === 'verify' && bankDocId) {
        await api.verifyAuthorBank?.(bankDocId, n);
        toast.ok('ยืนยันเอกสารบัญชีแล้ว');
      }
      await load();
    } catch (e) {
      notifyError(e);
    } finally {
      setBusy('');
    }
  }

  return (
    <div className="admin-page">
      <AdminPageHeader
        title="ถอน Diamond"
        desc="คิวถอน · ขั้นต่ำ / hold / อัตรา D→G · อนุมัติ / จ่าย (ยังไม่โอนธนาคารจริง)"
        action={(
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => { void load(); void loadSettings(); void loadIdentityQueue(); }}>
            รีเฟรช
          </button>
        )}
      />
      {(isMock || isMockMode) && (
        <MockBanner>mock payout · ตั้งค่าแพลตฟอร์มได้ · prod รัน migration 0077</MockBanner>
      )}

      <div className="card" style={{ marginBottom: 12, padding: 16 }}>
        <h3 style={{ margin: '0 0 4px', fontSize: 15 }}>ตั้งค่าถอน (แพลตฟอร์ม)</h3>
        <p className="muted" style={{ margin: '0 0 12px', fontSize: 12, lineHeight: 1.45 }}>
          ขั้นต่ำถอนบังคับ · hold วันก่อนถอนได้ · อัตราแลก Diamond→Gold · อัตรา Diamond→บาท (แสดงที่หน้าถอนเงินของ Creator) · ค่าธรรมเนียมเมื่อเกินโควต้าฟรีของระดับ
          {' · '}สูงสุดรายระดับแก้ที่หน้า ระดับ Creator
        </p>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'flex-end' }}>
          <div style={{ flex: '1 1 140px', maxWidth: 200 }}>
            <div className="muted" style={{ fontSize: 12, marginBottom: 4 }}>ขั้นต่ำถอน (D)</div>
            <TextInput
              type="number"
              min={0.01}
              step={0.01}
              inputMode="decimal"
              value={minText}
              onChange={(e) => setMinText(e.target.value)}
              aria-label="ขั้นต่ำถอนแพลตฟอร์ม"
            />
          </div>
          <div style={{ flex: '1 1 140px', maxWidth: 200 }}>
            <div className="muted" style={{ fontSize: 12, marginBottom: 4 }}>ขั้นต่ำถอนคริปโต (D)</div>
            <TextInput
              type="number"
              min={0.01}
              step={0.01}
              inputMode="decimal"
              value={cryptoMinText}
              onChange={(e) => setCryptoMinText(e.target.value)}
              aria-label="ขั้นต่ำถอนช่องทางคริปโต"
            />
          </div>
          <div style={{ flex: '1 1 140px', maxWidth: 200 }}>
            <div className="muted" style={{ fontSize: 12, marginBottom: 4 }}>ค่าธรรมเนียมเกินโควต้า (D)</div>
            <TextInput
              type="number"
              min={0}
              step={0.01}
              inputMode="decimal"
              value={feeText}
              onChange={(e) => setFeeText(e.target.value)}
              aria-label="ค่าธรรมเนียมเกินโควต้า"
            />
          </div>
          <div style={{ flex: '1 1 140px', maxWidth: 200 }}>
            <div className="muted" style={{ fontSize: 12, marginBottom: 4 }}>hold_days (รอโอนรายได้)</div>
            <TextInput
              type="number"
              min={0}
              max={365}
              step={1}
              inputMode="numeric"
              value={holdText}
              onChange={(e) => setHoldText(e.target.value)}
              aria-label="จำนวนวัน hold ก่อนถอนได้"
            />
          </div>
          <div style={{ flex: '1 1 140px', maxWidth: 200 }}>
            <div className="muted" style={{ fontSize: 12, marginBottom: 4 }}>อัตรา Diamond→Gold</div>
            <TextInput
              type="number"
              min={0.000001}
              max={1000}
              step={0.01}
              inputMode="decimal"
              value={rateText}
              onChange={(e) => setRateText(e.target.value)}
              aria-label="อัตราแลก Diamond เป็น Gold"
            />
          </div>
          <div style={{ flex: '1 1 140px', maxWidth: 200 }}>
            <div className="muted" style={{ fontSize: 12, marginBottom: 4 }}>อัตรา 1 Diamond = กี่บาท</div>
            <TextInput
              type="number"
              min={0.000001}
              max={100000}
              step={0.01}
              inputMode="decimal"
              value={bahtText}
              onChange={(e) => setBahtText(e.target.value)}
              aria-label="อัตราแลก Diamond เป็นบาท (แสดงที่หน้าถอนเงิน Creator)"
            />
          </div>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            disabled={settingsBusy || !plat}
            onClick={() => void saveSettings()}
          >
            {settingsBusy ? 'กำลังบันทึก…' : 'บันทึกตั้งค่า'}
          </button>
          {plat && (
            <span className="muted" style={{ fontSize: 12 }}>
              ปัจจุบัน · ขั้นต่ำ {plat.minimum_payout.toLocaleString()}
              {' · คริปโต '}{plat.crypto_minimum_payout.toLocaleString()}
              {' · fee '}{plat.payout_extra_fee.toLocaleString()} D
              {' · hold '}{plat.hold_days} วัน
              {' · D→G '}{plat.diamond_to_gold_rate}
              {' · D→฿ '}{plat.diamond_to_baht_rate}
            </span>
          )}
        </div>
      </div>

      {api.adminListPayoutIdentities && (
        <div className="card" style={{ marginBottom: 12, padding: 16 }}>
          <div className="row-between" style={{ marginBottom: 8 }}>
            <h3 style={{ margin: 0, fontSize: 15 }}>ยืนยันตัวตนรอตรวจ ({identityQueue.length})</h3>
          </div>
          <p className="muted" style={{ margin: '0 0 10px', fontSize: 12, lineHeight: 1.45 }}>
            Creator ถอนเงินได้หลังแอดมินอนุมัติการยืนยันตัวตน · เปิดหน้า Creator เพื่อดูเอกสารและอนุมัติ
          </p>
          {identityQueue.length === 0 && <div className="muted" style={{ fontSize: 13 }}>ไม่มีรายการรอตรวจ</div>}
          <div className="admin-list">
            {identityQueue.map((r) => (
              <div key={r.author_id} className="admin-list-item">
                <div className="row-between">
                  <div>
                    <div style={{ fontWeight: 700 }}>{r.display_name || r.author_id}</div>
                    <div className="muted" style={{ fontSize: 12 }}>
                      {r.legal_name || '—'}
                      {r.submitted_at ? ` · ส่งเมื่อ ${new Date(r.submitted_at).toLocaleString('th-TH')}` : ''}
                    </div>
                  </div>
                  <Link to={`/admin/authors/${r.author_id}`} className="btn btn-primary btn-sm">ตรวจสอบ</Link>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="card" style={{ marginBottom: 12 }}>
        <div style={{ maxWidth: 560 }}>
          <div className="muted" style={{ fontSize: 12, marginBottom: 4 }}>หมายเหตุแอดมิน (บังคับบน prod)</div>
          <TextInput
            value={note}
            onChange={(e) => setNote(e.target.value)}
            aria-label="หมายเหตุแอดมิน"
          />
        </div>
      </div>
      <div className="admin-toolbar">
        <PillMenu value={status} options={OPTIONS} onChange={setStatus} ariaLabel="กรองสถานะถอน" />
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => void load()}>รีเฟรช</button>
        <span className="muted" style={{ fontSize: 12 }}>{filtered.length} รายการ</span>
      </div>
      <div className="card admin-table-card">
        <table className="admin-table wp-payout-admin-table">
          <thead>
            <tr>
              <th>เมื่อ</th>
              <th>Creator</th>
              <th>จำนวน (D)</th>
              <th>ค่าธรรมเนียม</th>
              <th>ยอดที่ต้องโอน</th>
              <th>ช่องทาง / บัญชีรับเงิน</th>
              <th>สถานะ</th>
              <th>การจัดการ</th>
            </tr>
          </thead>
          <tbody>
            {filtered.map((p) => {
              const rev = revealed[p.id];
              const isCrypto = p.payout_method === 'crypto';
              const fee = Number(p.fee_amount ?? 0);
              return (
                <tr key={p.id}>
                  <td className="muted" style={{ whiteSpace: 'nowrap', fontSize: 12 }}>
                    {new Date(p.created_at).toLocaleString('th-TH')}
                  </td>
                  <td>
                    <div style={{ fontWeight: 600 }}>{p.author_name || p.author_id}</div>
                    {p.bank_document_id
                      ? (
                        <div className="muted" style={{ fontSize: 11 }}>
                          {p.bank_verified ? 'เอกสารบัญชียืนยันแล้ว' : 'เอกสารบัญชียังไม่ยืนยัน'}
                        </div>
                      )
                      : <div className="muted" style={{ fontSize: 11 }}>ไม่มีเอกสารบัญชี</div>}
                  </td>
                  <td style={{ fontWeight: 700, whiteSpace: 'nowrap' }}>{p.amount.toLocaleString()}</td>
                  <td style={{ whiteSpace: 'nowrap' }}>
                    {fee > 0 ? `${fee.toLocaleString()} D` : <span className="muted">ฟรี</span>}
                  </td>
                  <td style={{ whiteSpace: 'nowrap' }}>
                    <div style={{ fontWeight: 700 }}>{formatBaht(payoutBaht(p.amount, p.baht_rate))}</div>
                    {p.baht_rate != null && (
                      <div className="muted" style={{ fontSize: 11 }}>
                        อัตรา 1 D = {p.baht_rate.toLocaleString('en-US', { maximumFractionDigits: 6 })} บาท
                      </div>
                    )}
                  </td>
                  <td style={{ minWidth: 240 }}>
                    {isCrypto ? (
                      <div style={{ fontSize: 13 }}>
                        USDT · {p.crypto_network ?? '—'}
                      </div>
                    ) : (
                      <div style={{ fontSize: 13 }}>
                        {p.bank_name || '—'} · ***{p.account_last4 ?? '—'}
                        {p.account_name ? <div className="muted" style={{ fontSize: 12 }}>{p.account_name}</div> : null}
                      </div>
                    )}
                    {!rev ? (
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        style={{ marginTop: 6 }}
                        disabled={revealBusy === p.id}
                        onClick={() => void reveal(p.id)}
                      >
                        {revealBusy === p.id ? 'กำลังเปิด…' : (isCrypto ? 'ดูที่อยู่ USDT' : 'ดูเลขบัญชีเต็ม')}
                      </button>
                    ) : (
                      <div style={{ marginTop: 6, display: 'grid', gap: 6 }}>
                        {rev.payout_method === 'crypto' ? (
                          <>
                            <code className="wp-payout-acct-full">{rev.crypto_address || '—'}</code>
                            <div className="muted" style={{ fontSize: 12 }}>เครือข่าย {rev.crypto_network || '—'}</div>
                            {rev.crypto_address && (
                              <button type="button" className="btn btn-ghost btn-sm" onClick={() => void copyText(rev.crypto_address ?? '')}>
                                คัดลอกที่อยู่
                              </button>
                            )}
                          </>
                        ) : (
                          <>
                            <code className="wp-payout-acct-full">{rev.bank_account_number || '—'}</code>
                            {rev.bank_account_number && (
                              <button type="button" className="btn btn-ghost btn-sm" onClick={() => void copyText(rev.bank_account_number ?? '')}>
                                คัดลอกเลขบัญชี
                              </button>
                            )}
                          </>
                        )}
                        {rev.bank_book_paths.length > 0 && (
                          <button type="button" className="btn btn-ghost btn-sm" onClick={() => void openBankBook(rev.bank_book_paths[0])}>
                            ดูสำเนาสมุดบัญชี
                          </button>
                        )}
                      </div>
                    )}
                  </td>
                  <td>
                    <Badge kind={p.status === 'paid' ? 'ok' : p.status === 'rejected' ? 'danger' : 'note'}>{p.status}</Badge>
                    {p.paid_at && <div className="muted" style={{ fontSize: 11, marginTop: 4 }}>จ่าย {new Date(p.paid_at).toLocaleString('th-TH')}</div>}
                    {p.admin_notes && <div className="muted" style={{ fontSize: 11, marginTop: 4 }}>{p.admin_notes}</div>}
                  </td>
                  <td>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 6, alignItems: 'flex-start' }}>
                      {p.bank_document_id && !p.bank_verified && (
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          disabled={!!busy}
                          onClick={() => void act(p.id, 'verify', p.bank_document_id ?? undefined)}
                        >
                          ยืนยันเอกสารบัญชี
                        </button>
                      )}
                      {p.status === 'pending' && (
                        <>
                          <button type="button" className="btn btn-primary btn-sm" disabled={!!busy} onClick={() => void act(p.id, 'approve')}>อนุมัติ</button>
                          <button type="button" className="btn btn-danger btn-sm" disabled={!!busy} onClick={() => void act(p.id, 'reject')}>ปฏิเสธ</button>
                          <button type="button" className="btn btn-ghost btn-sm" disabled={!!busy} onClick={() => void act(p.id, 'pay')}>บันทึกจ่ายเลย</button>
                        </>
                      )}
                      {p.status === 'approved' && (
                        <button type="button" className="btn btn-primary btn-sm" disabled={!!busy} onClick={() => void act(p.id, 'pay')}>
                          ทำเครื่องหมายจ่ายแล้ว
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
            {!filtered.length && (
              <tr>
                <td colSpan={8} className="muted">ยังไม่มีคำขอถอน</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
