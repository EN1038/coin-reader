import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../lib/supabase';
import type { LedgerEntry, LedgerKind, ReaderAchievementInfo, TopupCycleStatusInfo } from '../lib/types';
import { useApp, errMessage } from '../context/AppContext';
import { CoinAmount } from '../components/CoinAmount';
import { Topbar } from '../components/Topbar';
import { TopupCycleBar } from '../components/TopupCycleBar';
import { useSiteAsset } from '../context/SiteAssetsContext';
import { profilePathFor } from '../lib/profileSlug';
import { IconChevronRight } from '../components/icons';
import { toast } from '../components/Toast';

const KIND: Record<LedgerKind, string> = {
  topup: 'เติม Gold',
  topup_bonus: 'โบนัสระดับ',
  topup_cycle_bonus: 'โบนัสหลอดเติม',
  unlock: 'ปลดล็อก',
  unlock_work: 'ซื้อทั้งเรื่อง',
  checkin: 'เช็คอิน',
  referral: 'แนะนำเพื่อน (เลิกใช้)',
  tip: 'สนับสนุน',
  diamond_earn: 'ได้ Diamond',
  diamond_payout: 'ถอน Diamond',
  diamond_to_gold: 'แลก Diamond↔Gold',
  admin_grant: 'แอดมินเติม Gold',
  promo_code: 'แลกโค้ด Gold',
};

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
  const { user, gold, isMock, refresh } = useApp();
  const goldIcon = useSiteAsset('currency_gold');
  const nav = useNavigate();
  const [ledger, setLedger] = useState<LedgerEntry[]>([]);
  const [readerTier, setReaderTier] = useState<ReaderAchievementInfo | null>(null);
  const [cycle, setCycle] = useState<TopupCycleStatusInfo | null>(null);
  const [promoCode, setPromoCode] = useState('');
  const [promoBusy, setPromoBusy] = useState(false);

  useEffect(() => {
    if (!user) {
      nav('/auth/login?next=/wallet');
      return;
    }
    let cancelled = false;
    api.listLedger()
      .then((rows) => {
        if (!cancelled) setLedger(rows.filter((e) => e.currency !== 'diamond'));
      })
      .catch(() => {
        if (!cancelled) setLedger([]);
      });
    if (api.readerAchievement) {
      api.readerAchievement()
        .then((t) => {
          if (!cancelled) setReaderTier(t);
        })
        .catch(() => {
          if (!cancelled) setReaderTier(null);
        });
    } else if (!cancelled) {
      setReaderTier(null);
    }
    if (api.readerTopupCycleStatus) {
      api.readerTopupCycleStatus()
        .then((c) => { if (!cancelled) setCycle(c); })
        .catch(() => { if (!cancelled) setCycle(null); });
    } else if (!cancelled) {
      setCycle(null);
    }
    return () => { cancelled = true; };
  }, [user, nav, gold]);

  if (!user) return null;

  const backTo = profilePathFor(user);

  async function onRedeemPromo(e: React.FormEvent) {
    e.preventDefault();
    if (!api.redeemGoldPromoCode) {
      toast.error('ระบบแลกโค้ดยังไม่พร้อม');
      return;
    }
    const code = promoCode.trim();
    if (!code) {
      toast.error('กรอกโค้ด');
      return;
    }
    setPromoBusy(true);
    try {
      const r = await api.redeemGoldPromoCode(code);
      toast.ok(`ได้ ${r.gold} Gold จากโค้ด ${r.code}`);
      setPromoCode('');
      await refresh();
      const list = await api.listLedger().catch(() => []);
      setLedger(list.filter((e) => e.currency !== 'diamond'));
    } catch (err) {
      toast.error(errMessage(err));
    } finally {
      setPromoBusy(false);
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
              <Link to="/wallet/topup" className="btn btn-ghost btn-block">
                เติม Gold <IconChevronRight size={16} />
              </Link>
            </div>
          </section>

          {cycle && <TopupCycleBar status={cycle} />}

          {readerTier && !cycle && (
            <div className="wallet-meta-row">
              <div className={`wallet-meta-chip tier-badge tier-${readerTier.tier_id}`}>
                <span className="tier-badge-bob" aria-hidden />
                <span>
                  {readerTier.tier_label}
                  <small>
                    เติมสะสม {readerTier.lifetime_topup.toLocaleString()} G
                    {readerTier.next_tier_at != null ? ` · ถัดไป ${readerTier.next_tier_at.toLocaleString()}` : ''}
                  </small>
                </span>
              </div>
              {isMock && <span className="wallet-mock-tag">mock</span>}
            </div>
          )}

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

          <section className="wallet-ledger-sec">
            <div className="wallet-ledger-head">
              <h2>ประวัติธุรกรรม</h2>
              <span className="muted">อ่านอย่างเดียว</span>
            </div>

            {ledger.length === 0 ? (
              <div className="wallet-empty">
                <p>ยังไม่มีรายการ</p>
                <Link to="/wallet/topup" className="btn btn-primary btn-sm">เติม Gold ครั้งแรก</Link>
              </div>
            ) : (
              <div className="wallet-ledger">
                {ledger.map((e) => {
                  const currency = e.currency === 'diamond' ? 'diamond' : 'gold';
                  const abs = Math.abs(e.amount);
                  return (
                    <div key={e.id} className="wallet-ledger-row">
                      <div className="wallet-ledger-copy">
                        <span className={`kind-tag ${e.kind}`}>{KIND[e.kind] ?? e.kind}</span>
                        <strong className="wallet-ledger-label">{e.label}</strong>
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
