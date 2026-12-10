import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api, getSupabase, isMockMode, newIdempotencyKey } from '../lib/supabase';
import type { CoinPack, TopupCycleStatusInfo } from '../lib/types';
import type { ReaderTopupPricingSettings } from '../lib/api';
import { CoinAmount } from '../components/CoinAmount';
import { MockBanner } from '../components/MockBanner';
import { PageLoading } from '../components/PageLoading';
import { Topbar } from '../components/Topbar';
import { TopupCycleBar } from '../components/TopupCycleBar';
import { useApp } from '../context/AppContext';
import { useSiteAsset } from '../context/SiteAssetsContext';
import { toast } from '../components/Toast';
import { IconDownload, IconUpload, IconX } from '../components/icons';
import { TextInput } from '../components/TextInput';
import { downloadQrImage, qrFilename } from '../lib/qrImage';
import { prepareSlipImage } from '../lib/slipImage';
import {
  CUSTOM_TOPUP_PACK_ID,
  clearPendingOmiseTopup,
  createOmisePromptPayCharge,
  loadPendingOmiseTopup,
  restoreOmisePromptPayCharge,
  savePendingOmiseTopup,
  syncOmisePayment,
} from '../lib/omiseTopup';
import { mapOmiseFailure, notifyCode, notifyError } from '../lib/errors';
import {
  effectiveQrDeadlineMs,
  formatCountdown,
  QR_TTL_MS,
} from '../lib/omiseQrExpiry';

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

/** ค่า selected ของการ์ด "กำหนดยอดเอง" (ไม่ใช่ id ในฐานข้อมูล) */
const TOPUP_MAINTENANCE = true;
const CUSTOM_SELECT = '__custom__';

/** คืนจำนวนบาทเต็มที่อยู่ในช่วงที่เติมได้ ไม่ก็ null */
function parseCustomAmount(raw: string, min: number, max: number): number | null {
  if (!/^\d+$/.test(raw)) return null;
  const n = Number(raw);
  return n >= min && n <= max ? n : null;
}

type LiveCharge = {
  paymentId: string;
  chargeId: string;
  qrImage: string | null;
  amountThb: number;
  coins: number;
  bonusCoins: number;
  clientRequestId: string;
  packId: string;
  expiresAt: string | null;
  /** Local create/restore time — used to cap countdown if Omise still returns 24h */
  createdAt: string;
};

export function TopupPage() {
  const { user, balance, setBalance, isMock, loading: authLoading } = useApp();
  const goldIcon = useSiteAsset('currency_gold');
  const nav = useNavigate();
  const [packs, setPacks] = useState<CoinPack[]>([]);
  const [packsLoaded, setPacksLoaded] = useState(false);
  const [pricing, setPricing] = useState<ReaderTopupPricingSettings | null>(null);
  const [pricingUnavailable, setPricingUnavailable] = useState(false);
  const [selected, setSelected] = useState('');
  const [topupTermsAccepted, setTopupTermsAccepted] = useState(false);
  const [paymentChannel, setPaymentChannel] = useState<'promptpay' | 'bank'>('promptpay');
  /** ยอดบาทที่ผู้ใช้กรอกเอง (เฉพาะตอน selected === CUSTOM_SELECT) */
  const [customAmount, setCustomAmount] = useState('');
  const [slipName, setSlipName] = useState('');
  const [slipUrl, setSlipUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [waitingPay, setWaitingPay] = useState(false);
  const [live, setLive] = useState<LiveCharge | null>(null);
  const [qrExpired, setQrExpired] = useState(false);
  const [countdown, setCountdown] = useState<string | null>(null);
  const [restoring, setRestoring] = useState(false);
  const [cycle, setCycle] = useState<TopupCycleStatusInfo | null>(null);
  const [savingQr, setSavingQr] = useState(false);
  // สลิปหลักฐาน (โหมดจริง): แนบเผื่อจ่ายแล้วเหรียญไม่เข้า ให้ทีมงานตรวจย้อนหลัง
  const [evFile, setEvFile] = useState<File | null>(null);
  const [evPreview, setEvPreview] = useState('');
  const [evNote, setEvNote] = useState('');
  const [evBusy, setEvBusy] = useState(false);
  const [evSent, setEvSent] = useState(0);
  const [evInputKey, setEvInputKey] = useState(0);
  const [evDragging, setEvDragging] = useState(false);
  const evInputRef = useRef<HTMLInputElement | null>(null);
  const [ref] = useState(() => `SM${Date.now().toString().slice(-8)}`);
  const pollTimerRef = useRef<number | null>(null);
  const pollFailRef = useRef(0);
  const restoredRef = useRef(false);

  const mockPath = isMock || isMockMode;
  const omisePath = !mockPath;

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

  function stopPoll() {
    if (pollTimerRef.current != null) {
      window.clearTimeout(pollTimerRef.current);
      pollTimerRef.current = null;
    }
    setWaitingPay(false);
    pollFailRef.current = 0;
  }

  useEffect(() => () => stopPoll(), []);

  /** ล้าง QR เดิมเมื่อเปลี่ยนยอด/แพ็ก (ทำเหมือนการกดเลือกแพ็ก) */
  function resetLiveForSelection() {
    stopPoll();
    setLive(null);
    setQrExpired(false);
    clearPendingOmiseTopup();
  }

  /** กู้การเลือกจาก QR ที่ค้างอยู่ — ถ้าเป็นยอดอิสระให้กรอกยอดเดิมกลับเข้าช่อง */
  function restoreSelection(packId: string, amountThb: number) {
    if (packId === CUSTOM_TOPUP_PACK_ID) {
      setCustomAmount(String(amountThb));
      setSelected(CUSTOM_SELECT);
    } else {
      setSelected(packId);
    }
  }

  // Countdown: min(Omise expires_at, createdAt + 15m) — never show ~24h leftovers
  useEffect(() => {
    if (!live) {
      setCountdown(null);
      return;
    }
    const deadline = effectiveQrDeadlineMs(live.expiresAt, live.createdAt);
    const tick = () => {
      const left = deadline - Date.now();
      if (left <= 0) {
        setCountdown('0:00');
        setQrExpired(true);
        stopPoll();
        return;
      }
      setQrExpired(false);
      setCountdown(formatCountdown(left));
    };
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [live?.expiresAt, live?.createdAt, live?.paymentId]);

  useEffect(() => {
    if (authLoading) return;
    if (!user) {
      nav('/auth/login?next=/wallet/topup');
      return;
    }
    if (TOPUP_MAINTENANCE) {
      setPacksLoaded(true);
      return;
    }
    let cancelled = false;
    void reloadCycle();

    (async () => {
      const [list, pricingSettings] = await Promise.all([
        api.listPacks().catch(() => [] as CoinPack[]),
        api.readerTopupPricing().catch(() => null),
      ]);
      if (cancelled) return;
      setPricing(pricingSettings);
      setPricingUnavailable(!pricingSettings);
      const active = pricingSettings
        ? list.filter((p) => p.active !== false && p.amount_thb >= pricingSettings.minimum_thb && p.amount_thb <= pricingSettings.maximum_thb)
        : [];
      setPacks(active);
      setPacksLoaded(true);
      setSelected((prev) => {
        if (prev === CUSTOM_SELECT) return prev;
        if (prev && active.some((p) => p.id === prev)) return prev;
        return active.find((p) => p.coins === 300)?.id ?? active[0]?.id ?? '';
      });
    })();

    return () => { cancelled = true; };
  }, [user, nav, mockPath, authLoading]);

  // Restore pending charge from sessionStorage (never auto-create a new charge)
  useEffect(() => {
    if (TOPUP_MAINTENANCE || authLoading || !user || !omisePath || restoredRef.current) return;
    restoredRef.current = true;
    const pending = loadPendingOmiseTopup();
    if (!pending?.paymentId) return;

    let cancelled = false;
    setRestoring(true);
    void (async () => {
      try {
        const st = await syncOmisePayment(pending.paymentId, { maxAttempts: 2 }).catch(() => null);
        if (cancelled) return;
        if (st?.status === 'successful') {
          clearPendingOmiseTopup();
          setBalance(st.balance);
          await reloadCycle();
          toast.ok('รายการนี้ชำระแล้ว');
          const q = encodeURIComponent(pending.chargeId || st.provider_charge_id || '');
          nav(`/wallet/pay/success?charge=${q}`, {
            state: {
              coins: (st.coins || pending.coins) + (st.bonus_coins || pending.bonusCoins),
              balance: st.balance,
              replayed: true,
            },
          });
          return;
        }
        if (st?.status === 'failed' || st?.status === 'expired') {
          clearPendingOmiseTopup();
          setQrExpired(true);
          return;
        }

        const pendingCreated = pending.createdAt || pending.savedAt || new Date().toISOString();
        if (effectiveQrDeadlineMs(pending.expiresAt, pendingCreated) <= Date.now()) {
          restoreSelection(pending.packId, pending.amountThb);
          setLive({
            paymentId: pending.paymentId,
            chargeId: pending.chargeId,
            qrImage: null,
            amountThb: pending.amountThb,
            coins: pending.coins,
            bonusCoins: pending.bonusCoins,
            clientRequestId: pending.clientRequestId,
            packId: pending.packId,
            expiresAt: pending.expiresAt,
            createdAt: pendingCreated,
          });
          setQrExpired(true);
          return;
        }

        const restored = await restoreOmisePromptPayCharge({
          paymentId: pending.paymentId,
          packId: pending.packId,
          clientRequestId: pending.clientRequestId,
        });
        if (cancelled) return;
        if (restored.already_paid) {
          clearPendingOmiseTopup();
          toast.ok('รายการนี้ชำระแล้ว');
          const q = restored.charge_id ? `?charge=${encodeURIComponent(restored.charge_id)}` : '';
          nav(`/wallet/pay/success${q}`, {
            state: {
              coins: restored.coins + restored.bonus_coins,
              balance,
              replayed: true,
            },
          });
          return;
        }
        restoreSelection(pending.packId, pending.amountThb);
        const next: LiveCharge = {
          paymentId: restored.payment_id,
          chargeId: restored.charge_id || pending.chargeId,
          qrImage: restored.qr_image,
          amountThb: restored.amount_thb || pending.amountThb,
          coins: restored.coins || pending.coins,
          bonusCoins: restored.bonus_coins || pending.bonusCoins,
          clientRequestId: pending.clientRequestId,
          packId: pending.packId,
          expiresAt: restored.expires_at || pending.expiresAt,
          createdAt: pendingCreated,
        };
        setLive(next);
        savePendingOmiseTopup({
          paymentId: next.paymentId,
          chargeId: next.chargeId,
          packId: next.packId,
          amountThb: next.amountThb,
          coins: next.coins,
          bonusCoins: next.bonusCoins,
          clientRequestId: next.clientRequestId,
          expiresAt: next.expiresAt,
          createdAt: next.createdAt,
          savedAt: new Date().toISOString(),
        });
        if (effectiveQrDeadlineMs(next.expiresAt, next.createdAt) <= Date.now()) {
          setQrExpired(true);
        } else {
          startPoll(next.paymentId, next.chargeId, next.coins, next.bonusCoins);
        }
      } catch {
        /* keep pending; user can create new QR */
      } finally {
        if (!cancelled) setRestoring(false);
      }
    })();

    return () => { cancelled = true; };
  // eslint-disable-next-line react-hooks/exhaustive-deps -- restore once per session user
  }, [authLoading, user, omisePath]);

  const isBankTransfer = paymentChannel === 'bank';
  const customMinThb = pricing?.custom_minimum_thb ?? 0;
  const customMaxThb = pricing?.maximum_thb ?? 0;
  const customThb = pricing ? parseCustomAmount(customAmount, customMinThb, customMaxThb) : null;
  const amountToGold = (amount: number) => Math.max(
    0,
    amount - (pricing && amount < pricing.fee_threshold_thb ? pricing.fee_gold : 0),
  );
  const customPack: CoinPack | null = customThb == null ? null : ({
    id: CUSTOM_TOPUP_PACK_ID,
    name: 'เติมตามจำนวน',
    coins: amountToGold(customThb),
    bonus_coins: 0,
    bonus_claim_limit: 0,
    bonus_eligible: false,
    amount_thb: customThb,
    active: true,
  } as CoinPack);
  // แพ็กที่ใช้งานจริง: แพ็กจาก CMS หรือยอดอิสระที่กรอกครบช่วงแล้ว
  const pack = selected === CUSTOM_SELECT
    ? (customPack ?? undefined)
    : packs.find((p) => p.id === selected);
  const visiblePacks = pricing ? packs.filter((p) => p.amount_thb >= pricing.minimum_thb) : [];
  const shownCoins = (selectedPack: CoinPack) => pricing
    ? Math.max(0, selectedPack.amount_thb - (selectedPack.amount_thb < pricing.fee_threshold_thb ? pricing.fee_gold : 0))
    : 0;
  const mockQr = pack && mockPath ? fakeQr(`${ref}-${pack.amount_thb}`) : '';

  function onSlip(file: File | undefined) {
    setSlipName(file?.name ?? '');
    if (slipUrl) URL.revokeObjectURL(slipUrl);
    setSlipUrl(file ? URL.createObjectURL(file) : '');
  }

  function pickEvidence(file: File | undefined) {
    setEvPreview((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return file ? URL.createObjectURL(file) : '';
    });
    setEvFile(file ?? null);
  }

  async function sendEvidence() {
    if (TOPUP_MAINTENANCE) {
      toast.error('ระบบเติมเงินอยู่ระหว่างการปรับปรุง');
      return;
    }
    if (!live || evBusy) return;
    if (!evFile) {
      notifyCode('PAY-016');
      return;
    }
    if (!api.submitTopupSlip) {
      notifyCode('SYS-015');
      return;
    }
    setEvBusy(true);
    try {
      const blob = await prepareSlipImage(evFile);
      await api.submitTopupSlip({ payment_id: live.paymentId, file: blob, note: evNote });
      const charge = encodeURIComponent(live.chargeId || live.paymentId.slice(0, 8));
      const paymentStatus = await syncOmisePayment(live.paymentId, { maxAttempts: 2 }).catch(() => null);
      if (paymentStatus?.status === 'successful') {
        stopPoll();
        clearPendingOmiseTopup();
        setBalance(paymentStatus.balance);
        await reloadCycle();
        nav(`/wallet/pay/success?charge=${charge}`, {
          replace: true,
          state: { coins: live.coins + live.bonusCoins, balance: paymentStatus.balance },
        });
        return;
      }
      setEvSent((n) => n + 1);
      pickEvidence(undefined);
      setEvNote('');
      setEvInputKey((k) => k + 1);
      nav(`/wallet/pay/submitted?charge=${charge}`, { replace: true, state: { slipSubmitted: true } });
    } catch (e) {
      notifyError(e, { scope: 'topup' });
    } finally {
      setEvBusy(false);
    }
  }

  async function saveQr(src: string, amountThb: number, refCode: string) {
    if (!src || savingQr) return;
    setSavingQr(true);
    try {
      const asPng = await downloadQrImage(src, qrFilename({ amountThb, ref: refCode }));
      toast.ok(asPng
        ? 'บันทึกภาพ QR แล้ว เปิดแอปธนาคารแล้วเลือกสแกนจากรูปภาพได้เลย'
        : 'บันทึกไฟล์ QR แล้ว');
    } catch {
      notifyCode('PAY-107');
    } finally {
      setSavingQr(false);
    }
  }

  function startPoll(paymentId: string, chargeId: string, paidCoins: number, packBonus: number) {
    stopPoll();
    setWaitingPay(true);
    const started = Date.now();

    const schedule = (delayMs: number) => {
      pollTimerRef.current = window.setTimeout(() => {
        void (async () => {
          try {
            if (Date.now() - started > QR_TTL_MS) {
              stopPoll();
              setQrExpired(true);
              notifyCode('PAY-108');
              return;
            }
            const st = await syncOmisePayment(paymentId, { maxAttempts: 3 });
            pollFailRef.current = 0;
            const qCharge = encodeURIComponent(chargeId || st.provider_charge_id || '');
            if (st.status === 'successful') {
              stopPoll();
              clearPendingOmiseTopup();
              setBalance(st.balance);
              await reloadCycle();
              const coinsAdded = paidCoins + packBonus;
              toast.ok('เติม Gold สำเร็จ');
              nav(`/wallet/pay/success?charge=${qCharge}`, {
                state: { coins: coinsAdded, balance: st.balance, replayed: false },
              });
              return;
            }
            if (st.status === 'failed' || st.status === 'expired') {
              stopPoll();
              clearPendingOmiseTopup();
              if (st.status === 'expired') {
                setQrExpired(true);
                notifyCode('PAY-108');
                return;
              }
              const failed = notifyCode(mapOmiseFailure(st.status));
              nav(`/wallet/pay/fail?charge=${qCharge}`, {
                state: { code: failed.code, failure_code: st.status },
              });
              return;
            }
            schedule(3000);
          } catch {
            // Network blips (ERR_CONNECTION_CLOSED): backoff, don't spam
            pollFailRef.current += 1;
            const backoff = Math.min(20_000, 3000 * (2 ** Math.min(pollFailRef.current, 3)));
            schedule(backoff);
          }
        })();
      }, delayMs);
    };

    schedule(1500);
  }

  async function startOmise() {
    if (TOPUP_MAINTENANCE) {
      toast.error('ระบบเติมเงินอยู่ระหว่างการปรับปรุง');
      return;
    }
    if (!pack || !omisePath) return;
    if (!topupTermsAccepted) {
      toast.error('กรุณายืนยันข้อตกลงการเติม Gold ก่อนดำเนินการ');
      return;
    }
    if (!getSupabase()) {
      notifyCode('SYS-001');
      return;
    }
    setBusy(true);
    stopPoll();
    setQrExpired(false);
    setLive(null);
    clearPendingOmiseTopup();
    const clientRequestId = newIdempotencyKey();
    try {
      const created = await createOmisePromptPayCharge({
        packId: pack.id,
        customAmountThb: selected === CUSTOM_SELECT ? pack.amount_thb : undefined,
        clientRequestId,
      });
      if (created.already_paid) {
        clearPendingOmiseTopup();
        const wallet = await api.myWallet().catch(() => null);
        if (wallet) setBalance(wallet.balance);
        await reloadCycle();
        toast.ok('รายการนี้ชำระแล้ว');
        const q = created.charge_id
          ? `?charge=${encodeURIComponent(created.charge_id)}`
          : '';
        nav(`/wallet/pay/success${q}`, {
          state: {
            coins: created.coins || pack.coins,
            balance: wallet?.balance ?? balance,
            replayed: true,
          },
        });
        return;
      }
      const qrSrc = created.qr_image || '';
      if (!qrSrc) {
        notifyCode('PAY-107');
        return;
      }
      const createdAt = new Date().toISOString();
      const next: LiveCharge = {
        paymentId: created.payment_id,
        chargeId: created.charge_id,
        qrImage: qrSrc,
        amountThb: created.amount_thb,
        coins: created.coins,
        bonusCoins: created.bonus_coins,
        clientRequestId,
        packId: pack.id,
        expiresAt: created.expires_at || null,
        createdAt,
      };
      setLive(next);
      savePendingOmiseTopup({
        paymentId: next.paymentId,
        chargeId: next.chargeId,
        packId: next.packId,
        amountThb: next.amountThb,
        coins: next.coins,
        bonusCoins: next.bonusCoins,
        clientRequestId: next.clientRequestId,
        expiresAt: next.expiresAt,
        createdAt: next.createdAt,
        savedAt: createdAt,
      });
      toast.info('สแกน QR ด้วยแอปธนาคารเพื่อชำระ');
      startPoll(next.paymentId, next.chargeId, next.coins, next.bonusCoins);
    } catch (e) {
      notifyError(e);
    } finally {
      setBusy(false);
    }
  }

  /**
   * ยกเลิก QR ที่รอจ่ายอยู่ เพื่อเลือกยอดใหม่
   * ฝั่งเซิร์ฟเวอร์ไม่ได้ยกเลิกรายการเดิม (ต้องคงสถานะ pending ไว้ให้ webhook เติม Gold ได้ถ้ามีการจ่ายแล้ว)
   */
  function cancelLiveQr() {
    stopPoll();
    setLive(null);
    setQrExpired(false);
    clearPendingOmiseTopup();
    toast.info('ยกเลิก QR แล้ว เลือกแพ็กใหม่ได้เลย');
  }

  async function payMock() {
    if (TOPUP_MAINTENANCE) {
      toast.error('ระบบเติมเงินอยู่ระหว่างการปรับปรุง');
      return;
    }
    if (!pack || !mockPath) return;
    if (!topupTermsAccepted) {
      toast.error('กรุณายืนยันข้อตกลงการเติม Gold ก่อนดำเนินการ');
      return;
    }
    if (!slipName) {
      notifyCode('PAY-016');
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
      const failed = notifyError(e, { scope: 'topup' });
      nav('/wallet/pay/fail', { state: { code: failed.code } });
    } finally {
      setBusy(false);
    }
  }

  if (authLoading) {
    return <PageLoading variant="full" label="กำลังตรวจสอบเซสชัน…" />;
  }
  if (!user) return null;
  if (TOPUP_MAINTENANCE) {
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
          <div className="pad form-narrow">
            <div className="card center mt-3" role="status" style={{ padding: 28 }}>
              <div className="pay-status-ic" style={{ color: 'var(--primary)', marginBottom: 8 }}>
                <IconX size={48} />
              </div>
              <h1 style={{ fontSize: 22, color: 'var(--text)', marginBottom: 8 }}>
                ระบบเติมเงินอยู่ระหว่างการปรับปรุง
              </h1>
              <p className="muted mt-3" style={{ lineHeight: 1.7 }}>
                ขออภัยในความไม่สะดวก ขณะนี้ไม่สามารถสร้างรายการเติมเงินหรือส่งสลิปได้
                <br />
                กรุณากลับมาใช้บริการใหม่ภายหลัง
              </p>
            </div>
            <Link to="/wallet" className="btn btn-ghost btn-block mt-3">กลับไปกระเป๋า</Link>
          </div>
        </div>
      </div>
    );
  }
  if (restoring) {
    return <PageLoading variant="full" label="กำลังกู้สถานะการชำระ…" />;
  }

  const showQr = !isBankTransfer && (omisePath ? live : (pack && mockPath));
  const qrSrc = omisePath ? (live?.qrImage || '') : mockQr;
  const payAmount = omisePath ? (live?.amountThb ?? pack?.amount_thb) : pack?.amount_thb;
  const canCreateQr = !isBankTransfer && Boolean(pricing && pack) && topupTermsAccepted && !busy && (!waitingPay || qrExpired);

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
            </p>
            <div
              role="group"
              aria-label="เลือกช่องทางเติมเงิน"
              style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 260px), 1fr))', gap: 10, padding: '0 16px 12px' }}
            >
              <button
                type="button"
                className="topup-channel"
                aria-pressed={paymentChannel === 'promptpay'}
                onClick={() => setPaymentChannel('promptpay')}
                style={{
                  width: '100%', margin: 0, minHeight: 84, cursor: 'pointer', textAlign: 'left', font: 'inherit',
                  borderColor: paymentChannel === 'promptpay' ? 'var(--primary)' : 'var(--line)',
                  boxShadow: paymentChannel === 'promptpay' ? '0 0 0 2px color-mix(in srgb, var(--primary) 18%, transparent)' : undefined,
                }}
              >
                <img src="/brand/promptpay-oip.webp" alt="พร้อมเพย์ PromptPay" width={132} height={42} style={{ width: 132, height: "auto" }} />
                <span>
                  <strong>พร้อมเพย์</strong>
                </span>
              </button>
              <button
                type="button"
                className="topup-channel"
                aria-pressed={paymentChannel === 'bank'}
                disabled={Boolean(live && !qrExpired)}
                onClick={() => {
                  setPaymentChannel('bank');
                  const eligiblePacks = visiblePacks;
                  if (selected !== CUSTOM_SELECT && !eligiblePacks.some((p) => p.id === selected)) {
                    setSelected(eligiblePacks[0]?.id ?? '');
                  }
                }}
                style={{
                  width: '100%', margin: 0, minHeight: 84, cursor: live && !qrExpired ? 'not-allowed' : 'pointer',
                  textAlign: 'left', font: 'inherit', opacity: live && !qrExpired ? 0.62 : 1,
                  borderColor: paymentChannel === 'bank' ? 'var(--primary)' : 'var(--line)',
                  boxShadow: paymentChannel === 'bank' ? '0 0 0 2px color-mix(in srgb, var(--primary) 18%, transparent)' : undefined,
                }}
              >
                <span aria-hidden="true" style={{ display: 'flex', flex: '0 0 132px', flexWrap: 'wrap', alignContent: 'center', justifyContent: 'center', gap: 5 }}>
                  {[
                    ['bbl', 'ธนาคารกรุงเทพ', '#1e4598'],
                    ['kbank', 'ธนาคารกสิกรไทย', '#138f2d'],
                    ['scb', 'ธนาคารไทยพาณิชย์', '#4e2e7f'],
                    ['ktb', 'ธนาคารกรุงไทย', '#1ba5e1'],
                    ['bay', 'ธนาคารกรุงศรีอยุธยา', '#7f6500'],
                    ['ttb', 'ทีเอ็มบีธนชาต', '#1279be'],
                    ['gsb', 'ธนาคารออมสิน', '#eb198d'],
                    ['baac', 'ธนาคารเพื่อการเกษตรและสหกรณ์การเกษตร', '#4b9b1d'],
                  ].map(([bank, name, color]) => (
                    <span key={bank} title={name} style={{ width: 30, height: 30, display: 'grid', placeItems: 'center', borderRadius: 8, background: color, overflow: 'hidden', flex: '0 0 auto' }}>
                      <img src={`/banks/brand/${bank}.svg`} alt="" width={20} height={20} style={{ width: 20, height: 20, objectFit: 'contain' }} />
                    </span>
                  ))}
                </span>
                <span>
                  <strong>โอนผ่านธนาคาร</strong>
                </span>
              </button>
            </div>
            {isBankTransfer ? null : omisePath ? (
              <MockBanner>
                สแกน QR PromptPay ด้วยแอปธนาคาร · ระบบเข้า Gold อัตโนมัติหลังชำระสำเร็จ ·{' '}
                <Link to="/legal/coins">นโยบายเหรียญ</Link>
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

          {pricingUnavailable ? (
            <div className="pad">
              <div className="card" style={{ maxWidth: 520, margin: '0 auto', padding: 20 }}>
                <h2 style={{ fontSize: 18, marginBottom: 8 }}>โหลดกติกาการเติมเงินไม่สำเร็จ</h2>
                <p className="muted" style={{ fontSize: 14, marginBottom: 0 }}>ลองรีเฟรชหน้าอีกครั้งก่อนเลือกแพ็ก</p>
              </div>
            </div>
          ) : packsLoaded && packs.length === 0 ? (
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
                {visiblePacks.map((pk) => (
                  <button
                    key={pk.id}
                    type="button"
                    className={`pack${selected === pk.id ? ' on' : ''}`}
                    disabled={(waitingPay && !qrExpired) || busy}
                    onClick={() => {
                      if ((waitingPay && !qrExpired) || busy) return;
                      setSelected(pk.id);
                      if (omisePath) {
                        stopPoll();
                        setLive(null);
                        setQrExpired(false);
                        clearPendingOmiseTopup();
                      }
                    }}
                  >
                    <div className="pack-copy">
                      <div className="pack-name">{pk.name || 'แพ็กเติม'}</div>
                      <div className="amt">
                        <CoinAmount value={shownCoins(pk)} size={22} />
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
                {(omisePath || isBankTransfer) && (
                  <button
                    type="button"
                    className={`pack${selected === CUSTOM_SELECT ? ' on' : ''}`}
                    disabled={(waitingPay && !qrExpired) || busy}
                    onClick={() => {
                      if ((waitingPay && !qrExpired) || busy) return;
                      if (selected !== CUSTOM_SELECT) {
                        setSelected(CUSTOM_SELECT);
                        resetLiveForSelection();
                      }
                    }}
                  >
                    <div className="pack-copy">
                      <div className="pack-name">กำหนดยอดเอง</div>
                      <div className="amt">
                        {customThb != null
                          ? <CoinAmount value={amountToGold(customThb)} size={22} />
                          : <span className="muted">—</span>}
                      </div>
                    </div>
                    <div className="baht">
                      {customThb != null
                        ? `${customThb.toLocaleString('th-TH')} บาท`
                        : `${customMinThb.toLocaleString('th-TH')}–${customMaxThb.toLocaleString('th-TH')} บาท`}
                    </div>
                  </button>
                )}
              </div>
              {(omisePath || isBankTransfer) && selected === CUSTOM_SELECT && (
                <div style={{ maxWidth: 520, margin: '12px auto 0', display: 'grid', gap: 6 }}>
                  <TextInput
                    id="topup-custom-amount"
                    inputMode="numeric"
                    value={customAmount}
                    placeholder={`ใส่จำนวนบาท ${customMinThb}–${customMaxThb.toLocaleString('th-TH')}`}
                    maxLength={5}
                    disabled={(waitingPay && !qrExpired) || busy}
                    aria-label="จำนวนเงินที่ต้องการเติม (บาท)"
                    onChange={(e) => {
                      const digits = e.target.value.replace(/\D/g, '');
                      setCustomAmount(digits);
                      if (live) resetLiveForSelection();
                    }}
                  />
                  <p className="fine-print" style={{ margin: 0 }}>
                    {customThb != null && pricing
                      ? `${amountToGold(customThb).toLocaleString('th-TH')} Gold`
                      : pricing ? `${customMinThb}–${customMaxThb.toLocaleString('th-TH')} บาท` : 'กำลังโหลดเงื่อนไขการเติมเงิน'}
                  </p>
                  {customAmount !== '' && customThb == null && (
                    <p className="fine-print" style={{ margin: 0 }}>
                      กรอกเป็นจำนวนเต็ม {customMinThb}–{customMaxThb.toLocaleString('th-TH')} บาท
                    </p>
                  )}
                </div>
              )}
              {showQr && pack && (
                <section className="qr-card">
                  <h2>{omisePath ? 'QR PromptPay' : 'QR PromptPay จำลอง'}</h2>
                  {qrExpired ? (
                    <p style={{ color: 'var(--danger)', fontWeight: 600, marginBottom: 12 }}>
                      QR หมดอายุแล้ว
                    </p>
                  ) : null}
                  {qrSrc ? (
                    <img
                      className="qr-card-img"
                      src={qrSrc}
                      alt={omisePath ? 'คิวอาร์พร้อมเพย์' : 'คิวอาร์โค้ดจำลอง ไม่ใช่พร้อมเพย์จริง'}
                      width={360}
                      height={360}
                      style={qrExpired ? { filter: 'blur(6px)', opacity: 0.45 } : undefined}
                    />
                  ) : (
                    <p className="muted">{qrExpired ? 'QR หมดอายุแล้ว — สร้างใหม่ด้านล่าง' : 'กำลังโหลด QR…'}</p>
                  )}
                  {qrSrc && !qrExpired && (
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm qr-save-btn"
                      disabled={savingQr}
                      onClick={() => {
                        void saveQr(
                          qrSrc,
                          payAmount ?? 0,
                          omisePath && live ? (live.chargeId || live.paymentId.slice(0, 8)) : ref,
                        );
                      }}
                    >
                      <IconDownload size={18} />
                      <span>{savingQr ? 'กำลังบันทึก…' : 'บันทึกภาพ QR'}</span>
                    </button>
                  )}
                  <p>จำนวน <strong>{(payAmount ?? 0).toLocaleString('th-TH')} บาท</strong></p>
                  {omisePath && live ? (
                    <p className="muted">รหัสอ้างอิง {live.chargeId || live.paymentId.slice(0, 8)}</p>
                  ) : (
                    <p className="muted">รหัสอ้างอิง {ref}</p>
                  )}
                  {omisePath && countdown && !qrExpired && (
                    <p className="muted" style={{ marginTop: 4 }}>
                      หมดอายุใน <strong style={{ color: 'var(--text)' }}>{countdown}</strong>
                    </p>
                  )}
                  <p className="topup-pack-summary">
                    <span>ได้</span>
                    <CoinAmount value={omisePath && live ? live.coins : pack.coins} size={16} />
                    {((omisePath && live ? live.bonusCoins : pack.bonus_coins) > 0)
                      && (omisePath || pack.bonus_eligible !== false) && (
                      <>
                        <span>+ โบนัส</span>
                        <CoinAmount
                          value={omisePath && live ? live.bonusCoins : pack.bonus_coins}
                          size={16}
                        />
                      </>
                    )}
                  </p>
                  {omisePath && waitingPay && !qrExpired && (
                    <p className="muted" style={{ marginTop: 8 }}>
                      'รอการชำระจากแอปธนาคาร… หน้านี้จะอัปเดตเองเมื่อสำเร็จ'
                    </p>
                  )}
                  {omisePath && live && !qrExpired && (
                    <div style={{ marginTop: 12, display: 'grid', gap: 6, justifyItems: 'center' }}>
                      <p className="muted" style={{ fontSize: 13, margin: 0, textAlign: 'center' }}>
                        ต้องการเปลี่ยนยอด? ยกเลิก QR นี้แล้วเลือกแพ็กใหม่ · ถ้าสแกนจ่ายด้วย QR เดิมไปแล้ว Gold จะเข้าตามยอดเดิมอัตโนมัติ
                      </p>
                      <button type="button" className="btn btn-ghost btn-sm" onClick={cancelLiveQr}>
                        <IconX size={16} />
                        <span>ยกเลิก QR นี้</span>
                      </button>
                    </div>
                  )}
                  {mockPath && (
                    <>
                      <label className="slip-drop">
                        <span>{slipName ? `สลิป: ${slipName}` : 'อัปโหลดสลิป (ไฟล์รูปจำลอง)'}</span>
                        <input
                          type="file"
                          accept="image/*"
                          onChange={(e) => onSlip(e.target.files?.[0])}
                        />
                      </label>
                      {slipUrl && <img className="slip-preview" src={slipUrl} alt="ตัวอย่างสลิปที่เลือก" />}
                    </>
                  )}
                  {omisePath && live && (
                    <div className="slip-evidence" id="topup-slip-evidence">
                      {evFile ? (
                        <div className="slip-selected">
                          {evPreview && (
                            <img className="slip-preview" src={evPreview} alt="ตัวอย่างสลิปที่เลือก" />
                          )}
                          <p className="slip-selected-name">{evFile.name}</p>
                          <button
                            type="button"
                            className="slip-remove"
                            onClick={() => pickEvidence(undefined)}
                            aria-label="ลบรูปสลิปที่เลือก"
                          >
                            <IconX size={16} />
                            <span>ลบรูป</span>
                          </button>
                        </div>
                      ) : (
                        <div
                          className={`slip-drop slip-dropzone${evDragging ? ' is-dragging' : ''}`}
                          onClick={(e) => {
                            if (e.target !== evInputRef.current) evInputRef.current?.click();
                          }}
                          onDragOver={(e) => {
                            e.preventDefault();
                            setEvDragging(true);
                          }}
                          onDragLeave={() => setEvDragging(false)}
                          onDrop={(e) => {
                            e.preventDefault();
                            setEvDragging(false);
                            const file = e.dataTransfer.files.item(0);
                            if (!file) return;
                            if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
                              notifyCode('UPL-002');
                              return;
                            }
                            pickEvidence(file);
                          }}
                        >
                          <span className="slip-drop-label">
                            <span className="slip-drop-icon"><IconUpload size={24} /></span>
                            <span>เลือกรูปสลิป (JPEG / PNG / WebP)</span>
                          </span>
                          <span className="slip-drop-hint">หรือลากไฟล์มาวางตรงนี้</span>
                          <input
                            ref={evInputRef}
                            key={evInputKey}
                            type="file"
                            accept="image/jpeg,image/png,image/webp"
                            onChange={(e) => {
                              pickEvidence(e.target.files?.[0]);
                              e.currentTarget.value = '';
                            }}
                            hidden
                          />
                        </div>
                      )}
                      <TextInput
                        value={evNote}
                        onChange={(e) => setEvNote(e.target.value)}
                        placeholder="หมายเหตุถึงทีมงาน (ไม่บังคับ)"
                        maxLength={500}
                        aria-label="หมายเหตุสลิป"
                      />
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm slip-evidence-send"
                        disabled={evBusy || !evFile}
                        onClick={() => { void sendEvidence(); }}
                      >
                        <IconUpload size={18} />
                        <span>{evBusy ? 'กำลังส่งสลิป…' : 'ส่งสลิป'}</span>
                      </button>
                      {evSent > 0 && (
                        <p className="muted">ส่งสลิปแล้ว {evSent} ใบ · รหัสอ้างอิง {live.chargeId || live.paymentId.slice(0, 8)}</p>
                      )}
                      <h3>โอนแล้วแต่ Gold ยังไม่เข้า?</h3>
                      <p className="muted">
                        แนบสลิปไว้เป็นหลักฐาน ทีมงานจะตรวจสอบย้อนหลังให้ ·
                        หากระบบตรวจพบการชำระ Gold จะเข้าอัตโนมัติอยู่แล้ว
                      </p>
                    </div>
                  )}
                </section>
              )}

              <div className="notice">
                <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10 }}>
                  <input
                    id="topup-terms-accepted"
                    type="checkbox"
                    checked={topupTermsAccepted}
                    onChange={(e) => setTopupTermsAccepted(e.target.checked)}
                    aria-label="ยืนยันว่าอ่านและยอมรับเงื่อนไขการใช้งานและนโยบายความเป็นส่วนตัวก่อนเติมเงิน"
                    style={{ width: 20, height: 20, flex: '0 0 20px', margin: '2px 0 0', accentColor: 'var(--primary)' }}
                  />
                  <span>
                    <label htmlFor="topup-terms-accepted">ฉันได้อ่านและยอมรับ</label>{' '}
                    <Link to="/legal/tos" style={{ color: 'var(--primary)', textDecoration: 'underline', textUnderlineOffset: 3 }}>
                      เงื่อนไขและข้อตกลงการใช้งาน
                    </Link>{' '}และ{' '}
                    <Link to="/legal/privacy" style={{ color: 'var(--primary)', textDecoration: 'underline', textUnderlineOffset: 3 }}>
                      นโยบายความเป็นส่วนตัว
                    </Link>{' '}ก่อนดำเนินการเติมเงิน
                  </span>
                </div>
              </div>
              <div className="pay-bar">
                {isBankTransfer ? (
                  <button type="button" className="btn btn-coin btn-block" disabled>
                    โอนผ่านธนาคาร
                  </button>
                ) : omisePath ? (
                  <button
                    type="button"
                    className="btn btn-coin btn-block"
                    disabled={waitingPay && !qrExpired ? evBusy : !canCreateQr}
                    onClick={() => {
                      if (waitingPay && !qrExpired && live) {
                        document.getElementById('topup-slip-evidence')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                        if (evFile) void sendEvidence();
                        return;
                      }
                      void startOmise();
                    }}
                  >
                    {busy
                      ? 'กำลังสร้าง QR…'
                      : waitingPay && !qrExpired
                        ? 'ส่งสลิป'
                        : !pack
                          ? (selected === CUSTOM_SELECT ? 'ระบุยอดที่ต้องการ' : 'เลือกแพ็ก')
                          : qrExpired || live
                            ? `สร้าง QR ใหม่ ${pack.amount_thb} บาท`
                            : `สร้าง QR PromptPay ${pack.amount_thb} บาท`}
                  </button>
                ) : (
                  <button
                    type="button"
                    className="btn btn-coin btn-block"
                    disabled={!pack || !topupTermsAccepted || busy}
                    onClick={() => { void payMock(); }}
                  >
                    {busy
                      ? 'กำลังเติม…'
                      : !pack
                        ? 'เลือกแพ็ก'
                        : `ยืนยันการโอนจำลอง ${pack.amount_thb} บาท`}
                  </button>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}


