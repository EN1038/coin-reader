import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../lib/supabase';
import type { FreeCoinLot, LedgerEntry, LedgerKind, TopupCycleStatusInfo } from '../lib/types';
import { useApp } from '../context/AppContext';
import { CoinAmount } from '../components/CoinAmount';
import { PageLoading } from '../components/PageLoading';
import { Topbar } from '../components/Topbar';
import { TopupCycleBar } from '../components/TopupCycleBar';
import { useSiteAsset } from '../context/SiteAssetsContext';
import { profilePathFor } from '../lib/profileSlug';
import { IconChevronRight } from '../components/icons';
import { toast } from '../components/Toast';
import { notifyError, notifyCode } from '../lib/errors';

const KIND: Record<LedgerKind, string> = {
  topup: 'เติม Gold',
  topup_bonus: 'โบนัส',
  topup_cycle_bonus: 'โบนัสหลอดเติม',
  unlock: 'ใช้ Gold',
  unlock_work: 'ซื้อทั้งเรื่อง',
  checkin: 'เช็คอิน',
  referral: 'แนะนำเพื่อน (เลิกใช้)',
  tip: 'สนับสนุน',
  diamond_earn: 'ได้ Diamond',
  diamond_payout: 'ถอน Diamond',
  diamond_to_gold: 'แลก Diamond↔Gold',
  admin_grant: 'แอดมินเติมให้',
  promo_code: 'แลกโค้ด',
};

const LOT_STATUS: Record<FreeCoinLot['status'], string> = {
  active: 'ใช้ได้',
  used: 'ใช้หมดแล้ว',
  expired: 'หมดอายุ',
};

function formatDay(iso: string): string {
  return new Date(iso).toLocaleDateString('th-TH', {
    timeZone: 'Asia/Bangkok',
    day: 'numeric',
    month: 'short',
    year: '2-digit',
  });
}

function formatWhen(iso: string): string {
  return new Date(iso).toLocaleString('th-TH', {
    timeZone: 'Asia/Bangkok',
    day: 'numeric',
    month: 'short',
    year: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function WalletPage() {
  const { user, gold, freeGold: freeGoldRaw, refresh, loading: authLoading } = useApp();
  const freeGold = Math.min(freeGoldRaw, gold);
  const paidGold = Math.max(gold - freeGold, 0);
  const [freeLots, setFreeLots] = useState<FreeCoinLot[]>([]);
  const [freeNearest, setFreeNearest] = useState<string | null>(null);
  const goldIcon = useSiteAsset('currency_gold');
  const nav = useNavigate();
  const [ledger, setLedger] = useState<LedgerEntry[]>([]);
  const [ledgerLoading, setLedgerLoading] = useState(true);
  const [cycle, setCycle] = useState<TopupCycleStatusInfo | null>(null);
  const [promoCode, setPromoCode] = useState('');
  const [promoBusy, setPromoBusy] = useState(false);

  useEffect(() => {
    if (authLoading) return;
    if (!user) {
      nav('/auth/login?next=/wallet');
      return;
    }
    let cancelled = false;
    setLedgerLoading(true);
    api.listLedger()
      .then((rows) => {
        if (!cancelled) setLedger(rows.filter((e) => e.currency !== 'diamond'));
      })
      .catch(() => {
        if (!cancelled) setLedger([]);
      })
      .finally(() => {
        if (!cancelled) setLedgerLoading(false);
      });
    if (api.myFreeCoins) {
      api.myFreeCoins()
        .then((f) => {
          if (cancelled) return;
          setFreeLots(f.lots);
          setFreeNearest(f.nearest_expires_at);
        })
        .catch(() => {
          if (cancelled) return;
          setFreeLots([]);
          setFreeNearest(null);
        });
    }
    if (api.readerTopupCycleStatus) {
      api.readerTopupCycleStatus()
        .then((c) => { if (!cancelled) setCycle(c); })
        .catch(() => { if (!cancelled) setCycle(null); });
    } else if (!cancelled) {
      setCycle(null);
    }
    return () => { cancelled = true; };
  }, [user, nav, gold, authLoading]);

  if (authLoading) return <PageLoading variant="full" label="กำลังตรวจสอบเซสชัน…" />;
  if (!user) return null;

  const backTo = profilePathFor(user);

  async function onRedeemPromo(e: React.FormEvent) {
    e.preventDefault();
    if (!api.redeemGoldPromoCode) {
      notifyCode('SYS-015');
      return;
    }
    const code = promoCode.trim();
    if (!code) {
      notifyCode('VAL-107');
      return;
    }
    setPromoBusy(true);
    try {
      const r = await api.redeemGoldPromoCode(code);
      toast.ok(
        r.free
          ? `ได้ ${r.gold} Gold (เหรียญฟรี) จากโค้ด ${r.code}${r.expires_at ? ` · ใช้ได้ถึง ${formatDay(r.expires_at)}` : ''}`
          : `ได้ ${r.gold} Gold จากโค้ด ${r.code}`,
      );
      setPromoCode('');
      await refresh();
      setLedgerLoading(true);
      const list = await api.listLedger().catch(() => []);
      setLedger(list.filter((e) => e.currency !== 'diamond'));
    } catch (err) {
      notifyError(err);
    } finally {
      setPromoBusy(false);
      setLedgerLoading(false);
    }
  }

  return (
    <>
      <Topbar title="กระเป๋าเหรียญ" back={backTo} showCoin={false} />

      <div className="wallet-page">
        <div className="wallet-frame">
          <section className="wallet-balances wallet-balances-solo" aria-label="ยอดคงเหลือ">
            <div className="wallet-bal-card wallet-bal-gold">
              <div className="wallet-bal-head">
                <span className="wallet-bal-ic" aria-hidden>
                  <img src={goldIcon} alt="" width={28} height={28} decoding="async" />
                </span>
                <div className="wallet-bal-head-meta">
                  <strong>Gold</strong>
                  <span>ใช้ปลดล็อกตอน</span>
                </div>
              </div>
              <div className="wallet-bal-value">
                <CoinAmount value={gold} size={28} currency="gold" />
              </div>
              {freeGold > 0 && (
                <ul className="wallet-free-split" aria-label="แยกประเภทเหรียญ">
                  <li>
                    <span>เหรียญฟรี (ใช้ก่อน)</span>
                    <strong><CoinAmount value={freeGold} size={14} currency="gold" /></strong>
                  </li>
                  <li>
                    <span>เหรียญที่เติมเอง</span>
                    <strong><CoinAmount value={paidGold} size={14} currency="gold" /></strong>
                  </li>
                  {freeNearest && (
                    <li className="wallet-free-exp">
                      เหรียญฟรีหมดอายุ {formatDay(freeNearest)} · ใช้ปลดล็อกตอนได้ ทิปไม่ได้
                    </li>
                  )}
                </ul>
              )}
              <Link to="/wallet/topup" className="btn btn-ghost btn-block">
                เติม Gold <IconChevronRight size={16} />
              </Link>
            </div>
          </section>

          {cycle && <TopupCycleBar status={cycle} />}

          <form className="wallet-convert card" onSubmit={(e) => { void onRedeemPromo(e); }}>
            <div className="wallet-convert-head">
              <strong>แลกโค้ด Gold</strong>
              <span>ใช้ได้คนละ 1 ครั้งต่อโค้ด</span>
            </div>
            <div className="wallet-convert-row">
              <div className="field" style={{ flex: 1, marginBottom: 0 }}>
                <label htmlFor="wallet-promo-code">โค้ด</label>
                <input
                  id="wallet-promo-code"
                  value={promoCode}
                  onChange={(e) => setPromoCode(e.target.value.toUpperCase())}
                  placeholder="เช่น GOLD100"
                  autoComplete="off"
                  maxLength={40}
                />
              </div>
              <button type="submit" className="btn btn-primary" disabled={promoBusy}>
                {promoBusy ? 'กำลังแลก…' : 'แลก'}
              </button>
            </div>
          </form>

          {freeLots.length > 0 && (
            <section className="wallet-ledger-sec">
              <div className="wallet-ledger-head">
                <h2>เหรียญฟรีของฉัน</h2>
                <span className="muted">จากโค้ด · มีวันหมดอายุ</span>
              </div>
              <div className="wallet-ledger">
                {freeLots.map((l) => (
                  <div key={l.id} className="wallet-ledger-row">
                    <div className="wallet-ledger-copy">
                      <span className={`kind-tag free-lot-${l.status}`}>{LOT_STATUS[l.status]}</span>
                      <strong className="wallet-ledger-label">โค้ด {l.source_ref || '—'}</strong>
                      <span className="muted" style={{ fontSize: 12, display: 'block' }}>
                        ได้รับ {formatDay(l.granted_at)} · ใช้ได้ถึง {formatDay(l.expires_at)}
                      </span>
                      {l.expired_amount > 0 && (
                        <span className="muted" style={{ fontSize: 12, display: 'block' }}>
                          หมดอายุไป {l.expired_amount} Gold
                        </span>
                      )}
                    </div>
                    <div className="wallet-ledger-amt">
                      <span className="muted" style={{ fontSize: 12, marginRight: 6 }}>เหลือ</span>
                      <CoinAmount value={l.status === 'active' ? l.remaining : 0} size={16} currency="gold" />
                      <span className="muted" style={{ fontSize: 12, marginLeft: 6 }}>/ {l.amount}</span>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          <section className="wallet-ledger-sec">
            <div className="wallet-ledger-head">
              <h2>ประวัติธุรกรรม</h2>
              <span className="muted">อ่านอย่างเดียว</span>
            </div>

            {ledgerLoading ? (
              <p className="muted" style={{ padding: '12px 0' }}>กำลังโหลดประวัติ…</p>
            ) : ledger.length === 0 ? (
              <div className="wallet-empty">
                <p>ยังไม่มีรายการ</p>
                <Link to="/wallet/topup" className="btn btn-primary btn-sm">เติม Gold ครั้งแรก</Link>
              </div>
            ) : (
              <div className="wallet-ledger">
                {ledger.map((e) => {
                  const currency = e.currency === 'diamond' ? 'diamond' : 'gold';
                  const abs = Math.abs(e.amount);
                  const kindLabel = KIND[e.kind] ?? e.kind;
                  return (
                    <div key={e.id} className="wallet-ledger-row">
                      <div className="wallet-ledger-copy">
                        <span className={`kind-tag ${e.kind}`}>{kindLabel}</span>
                        <strong className="wallet-ledger-label">{e.label}</strong>
                        {e.reference ? (
                          <span className="muted" style={{ fontSize: 12, display: 'block' }}>
                            อ้างอิง {e.reference}
                          </span>
                        ) : null}
                        <time dateTime={e.created_at}>{formatWhen(e.created_at)}</time>
                      </div>
                      <div className={`wallet-ledger-amt ${e.amount > 0 ? 'plus' : e.amount < 0 ? 'minus' : ''}`}>
                        <span className="wallet-ledger-sign">{e.amount > 0 ? '+' : e.amount < 0 ? '−' : ''}</span>
                        <CoinAmount value={abs} size={16} currency={currency} />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      </div>
    </>
  );
}
