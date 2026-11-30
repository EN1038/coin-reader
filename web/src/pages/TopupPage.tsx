import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api, isMockMode, newIdempotencyKey } from '../lib/supabase';
import type { CoinPack, TopupCycleStatusInfo } from '../lib/types';
import { CoinAmount } from '../components/CoinAmount';
import { MockBanner } from '../components/MockBanner';
import { PageLoading } from '../components/PageLoading';
import { Topbar } from '../components/Topbar';
import { TopupCycleBar } from '../components/TopupCycleBar';
import { useApp, errMessage } from '../context/AppContext';
import { useSiteAsset } from '../context/SiteAssetsContext';
import { toast } from '../components/Toast';

function fakeQr(seed: string): string {
  const cells = 21;
  const bits: boolean[] = [];
  let h = 0;
  for (let i = 0; i < seed.length; i += 1) h = (h * 33 + seed.charCodeAt(i)) >>> 0;
  for (let i = 0; i < cells * cells; i += 1) {
    h = (h * 1664525 + 1013904223) >>> 0;
    const edge = i < cells || i >= cells * (cells - 1) || i % cells === 0 || i % cells === cells - 1;
    const finder = (i % cells < 6 && Math.floor(i / cells) < 6)
      || (i % cells > cells - 7 && Math.floor(i / cells) < 6)
      || (i % cells < 6 && Math.floor(i / cells) > cells - 7);
    bits.push(edge || finder || h % 3 === 0);
  }
  const rects = bits.map((on, i) => {
    if (!on) return '';
    const x = i % cells;
    const y = Math.floor(i / cells);
    return `<rect x="${x}" y="${y}" width="1" height="1"/>`;
  }).join('');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${cells} ${cells}" shape-rendering="crispEdges"><rect width="${cells}" height="${cells}" fill="#fff"/>${rects.replaceAll('<rect', '<rect fill="#0A0A0A"')}</svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

export function TopupPage() {
  const { user, balance, setBalance, isMock, loading: authLoading } = useApp();
  const goldIcon = useSiteAsset('currency_gold');
  const nav = useNavigate();
  const [packs, setPacks] = useState<CoinPack[]>([]);
  const [packsLoaded, setPacksLoaded] = useState(false);
  const [selected, setSelected] = useState('');
  const [slipName, setSlipName] = useState('');
  const [slipUrl, setSlipUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [cycle, setCycle] = useState<TopupCycleStatusInfo | null>(null);
  const [ref] = useState(() => `SM${Date.now().toString().slice(-8)}`);
  /** Soft-launch prod: catalog only — credit via admin using same CMS packs */
  const softLaunch = !isMock && !isMockMode;

  async function reloadCycle() {
    if (!api.readerTopupCycleStatus) {
      setCycle(null);
      return;
    }
    try {
      setCycle(await api.readerTopupCycleStatus());
    } catch {
      setCycle(null);
    }
  }

  useEffect(() => {
    if (authLoading) return;
    if (!user) {
      nav('/auth/login?next=/wallet/topup');
      return;
    }
    let cancelled = false;
    void reloadCycle();

    (async () => {
      const list = await api.listPacks().catch(() => [] as CoinPack[]);
      if (cancelled) return;
      const active = list.filter((p) => p.active !== false);
      setPacks(active);
      setPacksLoaded(true);
      setSelected((prev) => {
        if (prev && active.some((p) => p.id === prev)) return prev;
        return active.find((p) => p.coins === 300)?.id ?? active[0]?.id ?? '';
      });
    })();

    return () => { cancelled = true; };
  }, [user, nav, softLaunch, authLoading]);

  const pack = packs.find((p) => p.id === selected);
  const qr = useMemo(() => (pack ? fakeQr(`${ref}-${pack.amount_thb}`) : ''), [pack, ref]);

  function onSlip(file: File | undefined) {
    setSlipName(file?.name ?? '');
    if (slipUrl) URL.revokeObjectURL(slipUrl);
    setSlipUrl(file ? URL.createObjectURL(file) : '');
  }

  async function pay() {
    if (!pack || softLaunch) return;
    if (!slipName) {
      toast.error('อัปโหลดสลิปจำลองก่อนยืนยัน');
      return;
    }
    setBusy(true);
    nav('/wallet/pay/pending');
    try {
      await new Promise((r) => setTimeout(r, 500));
      const result = await api.mockTopup(pack.id, newIdempotencyKey());
      setBalance(result.balance);
      await reloadCycle();
      nav('/wallet/pay/success', {
        state: { coins: result.coins_added, balance: result.balance, replayed: result.replayed },
      });
    } catch (e) {
      toast.error(errMessage(e));
      nav('/wallet/pay/fail', { state: { message: errMessage(e) } });
    } finally {
      setBusy(false);
    }
  }

  if (authLoading) return <PageLoading variant="full" label="กำลังตรวจสอบเซสชัน…" />;
  if (!user) return null;

  return (
    <div className="topup-page">
      <Topbar
        title={(
          <span className="topup-page-title">
            <span>เติม</span>
            <img src={goldIcon} alt="" width={22} height={22} decoding="async" />
          </span>
        )}
        back="/wallet"
        showCoin={false}
      />

      <div className="topup-body">
        <div className="topup-body-inner">
          <div className="pad">
            <p className="muted topup-balance-line" style={{ marginBottom: 12 }}>
              <span>ยอดตอนนี้</span>
              <CoinAmount value={balance} size={16} />
              {softLaunch ? <span> · แพ็กจาก CMS</span> : <span> · ไม่มีการเรียกเก็บเงินจริง</span>}
            </p>
            {softLaunch ? (
              <MockBanner>
                Soft-launch: ยังไม่เปิดชำระเงินสาธารณะ · ดูแพ็กด้านล่างได้ · แอดมินเติมให้ด้วยแพ็ก CMS เดียวกันที่{' '}
                <Link to="/admin/users">/admin/users</Link>
              </MockBanner>
            ) : (
              <MockBanner>
                PromptPay/สลิปเป็นการจำลอง · แพ็กเกจมาจาก CMS เดียวกับหน้าจัดการแพ็ก
              </MockBanner>
            )}
            {cycle && (
              <div style={{ marginTop: 12 }}>
                <TopupCycleBar status={cycle} />
              </div>
            )}
          </div>

          {packsLoaded && packs.length === 0 ? (
            <div className="pad">
              <div className="card" style={{ maxWidth: 520, margin: '0 auto', padding: 20 }}>
                <h2 style={{ fontSize: 18, marginBottom: 8 }}>ยังไม่มีแพ็กเกจเติม</h2>
                <p className="muted" style={{ fontSize: 14, marginBottom: 0 }}>
                  ตั้งชื่อ · ยอดฐาน · โบนัสแพ็ก · จำนวนครั้งโบนัส · ราคาบาท ที่หน้า CMS แพ็กเกจ
                </p>
              </div>
            </div>
          ) : (
            <>
              <div className="pack-grid">
                {packs.map((pk) => (
                  <button
                    key={pk.id}
                    type="button"
                    className={`pack${selected === pk.id ? ' on' : ''}`}
                    onClick={() => setSelected(pk.id)}
                  >
                    <div className="pack-copy">
                      <div className="pack-name">{pk.name || 'แพ็กเติม'}</div>
                      <div className="amt">
                        <CoinAmount value={pk.coins} size={22} />
                      </div>
                      {pk.bonus_coins > 0 && (pk.bonus_eligible !== false) && (
                        <div className="bonus pack-bonus-row">
                          <span>+โบนัส</span>
                          <CoinAmount value={pk.bonus_coins} size={14} />
                          <span className="pack-bonus-limit">
                            {(pk.bonus_claim_limit ?? 0) <= 0
                              ? 'ทุกครั้ง'
                              : (pk.bonus_claim_limit === 1
                                ? 'ครั้งแรก'
                                : `${pk.bonus_claim_limit} ครั้งแรก`)}
                          </span>
                        </div>
                      )}
                      {pk.bonus_coins > 0 && pk.bonus_eligible === false && (
                        <div className="muted" style={{ fontSize: 12, marginTop: 2 }}>ใช้โบนัสแพ็กครบแล้ว</div>
                      )}
                    </div>
                    <div className="baht">{pk.amount_thb.toLocaleString('th-TH')} บาท</div>
                  </button>
                ))}
              </div>
              <p className="fine-print">
                ค่าที่แสดงมาจาก CMS · ยอดฐานนับเข้าหลอดโบนัส · โบนัสแพ็กเครดิตแยก (ไม่นับหลอด)
              </p>

              {pack && !softLaunch && (
                <section className="qr-card">
                  <h2>QR PromptPay จำลอง</h2>
                  <img src={qr} alt="คิวอาร์โค้ดจำลอง ไม่ใช่พร้อมเพย์จริง" width={180} height={180} />
                  <p>จำนวน <strong>{pack.amount_thb.toLocaleString('th-TH')} บาท</strong></p>
                  <p className="muted">รหัสอ้างอิง {ref}</p>
                  <p className="topup-pack-summary">
                    <span>ได้</span>
                    <CoinAmount value={pack.coins} size={16} />
                    {pack.bonus_coins > 0 && pack.bonus_eligible !== false && (
                      <>
                        <span>+ โบนัส</span>
                        <CoinAmount value={pack.bonus_coins} size={16} />
                      </>
                    )}
                    <span>· รวม</span>
                    <CoinAmount
                      value={pack.coins + (pack.bonus_eligible !== false ? (pack.bonus_coins || 0) : 0)}
                      size={16}
                    />
                  </p>
                  <label className="slip-drop">
                    <span>{slipName ? `สลิป: ${slipName}` : 'อัปโหลดสลิป (ไฟล์รูปจำลอง)'}</span>
                    <input
                      type="file"
                      accept="image/*"
                      onChange={(e) => onSlip(e.target.files?.[0])}
                    />
                  </label>
                  {slipUrl && <img className="slip-preview" src={slipUrl} alt="ตัวอย่างสลิปที่เลือก" />}
                </section>
              )}

              <div className="notice">
                เหรียญที่เติมแล้วคืนเงินสดไม่ได้ ไม่โอน และหายเมื่อปิดบัญชี · <Link to="/legal/coins">อ่านนโยบาย</Link>
              </div>
              {!softLaunch && (
                <div className="pay-bar">
                  <button
                    type="button"
                    className="btn btn-coin btn-block"
                    disabled={!pack || busy}
                    onClick={() => { void pay(); }}
                  >
                    {busy
                      ? 'กำลังเติม…'
                      : !pack
                        ? 'เลือกแพ็ก'
                        : `ยืนยันการโอนจำลอง ${pack.amount_thb} บาท`}
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
