import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Link, useOutletContext } from 'react-router-dom';
import { Badge } from '../../components/Badge';
import { Checkbox } from '../../components/Checkbox';
import { CoinAmount } from '../../components/CoinAmount';
import { MockBanner } from '../../components/MockBanner';
import { OtpInput } from '../../components/OtpInput';
import { RealEmailNotice } from '../../components/RealEmailNotice';
import { hasRealEmail } from '../../lib/realEmail';
import { Select } from '../../components/Select';
import { TextInput } from '../../components/TextInput';
import { toast } from '../../components/Toast';
import { useApp, errMessage } from '../../context/AppContext';
import type { AdminPayoutRow, WriterFinanceInfo, WriterPayoutIdentity } from '../../lib/api';
import { bankLogoSrc } from '../../lib/bankLogos';
import { relativeTime } from '../../lib/format';
import { api, isMockMode, newIdempotencyKey } from '../../lib/supabase';
import type { AuthorRecord } from '../../lib/types';
import { mockDb } from '../../lib/mock/store';
import { formatBaht, payoutBaht } from '../../lib/payoutMoney';
import {
  CRYPTO_NETWORKS,
  PAYOUT_TERMS_TEXT,
  THAI_BANKS,
  digitsOnly,
  emptyPayoutProfile,
  payoutMinForMethod,
  validatePayoutProfile,
  type CryptoNetwork,
  type WriterPayoutProfileInput,
} from '../../lib/writerApply';
import {
  IconBank,
  IconCard,
  IconCash,
  IconClock,
  IconCoin,
  IconDiamond,
  IconExchange,
  IconRefresh,
  IconSettings,
  IconTrend,
  IconWarning,
  IconX,
} from '../../components/icons';
import { requireApprovedAuthor } from './WriterLayout';
import {
  PayoutIdentityFields,
  emptyIdentityForm,
  identityFormFromSaved,
  uploadIdentityDocs,
  validateIdentityForm,
  type PayoutIdentityForm,
} from './PayoutIdentityFields';
import { notifyCode, notifyError } from '../../lib/errors';

/** รหัสยืนยันถอนเงินส่งทางอีเมล (Supabase Auth) — 6 หลัก */
const OTP_LEN = 6;
/** Supabase จำกัดการส่งอีเมลซ้ำ จึงรอ 60 วินาทีก่อนขอใหม่ */
const OTP_RESEND_SEC = 60;
/** รหัสสำหรับโหมดทดสอบ (mock) — ตรงกับหน้ายืนยันอีเมล */
const MOCK_OTP = '123456';

function BankLogo({ name }: { name: string }) {
  const src = bankLogoSrc(name);
  if (!src) return <IconBank size={14} />;
  return <img src={src} alt="" width={20} height={20} loading="lazy" />;
}

function maskAccount(n: string | null | undefined) {
  const d = (n ?? '').trim();
  return d ? `***${d.slice(-4)}` : '—';
}

function shortAddress(a: string | null | undefined) {
  const s = (a ?? '').trim();
  if (!s) return '—';
  return s.length <= 14 ? s : `${s.slice(0, 6)}…${s.slice(-4)}`;
}

type WithdrawStep = 1 | 2 | 3;
type WithdrawKind = 'bank' | 'coins';

function statusLabel(status: string) {
  if (status === 'paid') return 'จ่ายแล้ว';
  if (status === 'rejected') return 'ปฏิเสธ';
  if (status === 'approved') return 'อนุมัติแล้ว';
  if (status === 'pending') return 'รอดำเนินการ';
  return status;
}

function statusBadgeKind(status: string): 'ok' | 'danger' | 'note' {
  if (status === 'paid') return 'ok';
  if (status === 'rejected') return 'danger';
  return 'note';
}

function PayoutModal({
  open,
  title,
  onClose,
  children,
  wide,
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
  wide?: boolean;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = prev;
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div className="swal-overlay wp-modal-bg" role="presentation" onClick={onClose}>
      <div
        className={`wp-modal${wide ? ' is-wide' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onClick={(e) => e.stopPropagation()}
      >
        <header className="wp-modal-head">
          <h2>{title}</h2>
          <button type="button" className="wp-modal-x" onClick={onClose} aria-label="ปิด">
            <IconX size={16} />
          </button>
        </header>
        <div className="wp-modal-body">{children}</div>
      </div>
    </div>
  );
}

export function WriterPayoutPage() {
  const { author } = useOutletContext<{ author?: AuthorRecord }>();
  const { refresh, isMock, user } = useApp();
  const gate = requireApprovedAuthor(author);
  const [finance, setFinance] = useState<WriterFinanceInfo | null>(null);
  const [list, setList] = useState<AdminPayoutRow[]>([]);
  const [profile, setProfile] = useState<WriterPayoutProfileInput>(emptyPayoutProfile());
  /** ผลตรวจยืนยันตัวตนโดยแอดมิน (none / pending / approved / rejected) */
  const [identity, setIdentity] = useState<WriterPayoutIdentity | null>(null);
  const [idForm, setIdForm] = useState<PayoutIdentityForm>(emptyIdentityForm());
  // ตั้งค่าจริง (ขั้นต่ำ) ถูกกำหนดตอนเปิดฟอร์มถอน (openWithdraw) จากข้อมูลตั้งค่าแพลตฟอร์ม
  const [amount, setAmount] = useState(0);
  const [busy, setBusy] = useState(false);
  const [statusFilter, setStatusFilter] = useState('all');
  const [typeFilter, setTypeFilter] = useState('all');

  const [withdrawOpen, setWithdrawOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [withdrawStep, setWithdrawStep] = useState<WithdrawStep>(1);
  const [withdrawKind, setWithdrawKind] = useState<WithdrawKind>('bank');
  const [termsOpen, setTermsOpen] = useState(false);
  const [otp, setOtp] = useState('');
  const [otpCooldown, setOtpCooldown] = useState(0);

  async function load() {
    try {
      const fin = api.myWriterFinance ? await api.myWriterFinance() : null;
      setFinance(fin);
      if (fin?.payout_profile) {
        const p = fin.payout_profile;
        setProfile({
          method: p.method,
          currency: p.currency,
          bank_name: p.bank_name || THAI_BANKS[0],
          account_name: p.account_name || p.bank_account_name || '',
          bank_account_number: p.bank_account_number || '',
          crypto_network: (p.crypto_network as CryptoNetwork) || 'TRX',
          crypto_address: p.crypto_address || '',
          accept_terms: true,
        });
      } else {
        setProfile(emptyPayoutProfile());
      }
      const rows = api.listMyPayouts
        ? await api.listMyPayouts()
        : api.listPayouts
          ? (await api.listPayouts('all')).filter((p) => p.author_id === author?.id)
          : [];
      setList(rows);
    } catch (e) {
      notifyError(e);
    }
    if (api.myPayoutIdentity) {
      try {
        setIdentity(await api.myPayoutIdentity());
      } catch (e) {
        notifyError(e);
      }
    }
  }

  useEffect(() => {
    if (!author) return;
    void load();
  }, [author?.id]);

  const ach = finance?.achievement;
  // ทุกตัวเลขการเงินมาจากตั้งค่าแพลตฟอร์ม (/admin/payouts) และระดับ Creator — ไม่ฝังค่าในโค้ด
  // ยังโหลดไม่เสร็จ = 0/—  (ปุ่มถอนถูกปิดอยู่แล้วจนกว่าข้อมูลการเงินจะโหลด)
  const feePct = ach ? (ach.fee_bps / 100).toFixed(0) : '—';
  const platformMin = finance?.platform_minimum_payout ?? 0;
  const methodMin = payoutMinForMethod(finance?.payout_profile?.method ?? profile.method, finance?.crypto_minimum_payout ?? 0);
  const minPayout = Math.max(ach?.payout_min ?? platformMin, platformMin, methodMin);
  const d2gRate = finance?.diamond_to_gold_rate ?? 0;
  /** บาทต่อ 1 Diamond — แอดมินตั้งที่ /admin/payouts · ยังไม่โหลด = ไม่แสดงแถบ (กันโชว์ค่าเดาผิด) */
  const d2bRate = finance?.diamond_to_baht_rate;
  const maxPayout = ach?.payout_max ?? 0;
  const payoutsLeft = ach?.payouts_per_month == null
    ? null
    : Math.max(0, ach.payouts_per_month - (ach.payouts_used_this_month ?? 0));
  const payoutsUsed = ach?.payouts_used_this_month ?? 0;
  const payoutsCap = ach?.payouts_per_month ?? null;
  /** Free slots filled this month (clamped to cap so UI never shows 2/1). */
  const freeSlotsUsed = payoutsCap == null ? payoutsUsed : Math.min(payoutsUsed, payoutsCap);
  const overFreeQuota = payoutsCap != null && payoutsLeft === 0;
  const extraFee = finance?.payout_extra_fee ?? 0;
  const payoutFee = overFreeQuota ? extraFee : 0;
  const available = finance?.available ?? 0;
  /** Max requestable amount after reserving fee (e.g. 500 avail → withdrawable 480 when fee 20). */
  const withdrawable = Math.max(0, available - payoutFee);
  const minBalanceNeeded = minPayout + payoutFee;
  const canAffordMin = available >= minBalanceNeeded;
  const totalDebit = Math.round((Number(amount) + payoutFee) * 100) / 100;
  const balanceAfter = Math.round((available - totalDebit) * 100) / 100;
  /** Withdrawal is allowed only after the payout settings have been saved (server-side check too). */
  const profileReady = Boolean(finance?.payout_profile_complete);
  /** ต้องให้แอดมินอนุมัติการยืนยันตัวตนก่อนจึงแจ้งถอนได้ (ฐานข้อมูลบังคับซ้ำ) */
  const identityStatus = identity?.status ?? 'none';
  const identityApproved = identityStatus === 'approved';
  /** ขั้นต่ำที่แสดงในฟอร์มตั้งค่า ตามช่องทางที่เลือกอยู่ (คริปโตใช้ขั้นต่ำที่แอดมินตั้ง) */
  const settingsMin = Math.max(
    ach?.payout_min ?? platformMin,
    platformMin,
    payoutMinForMethod(profile.method, finance?.crypto_minimum_payout ?? 0),
  );
  const saved = finance?.payout_profile ?? null;
  const savedCrypto = saved?.method === 'crypto';
  /** พร้อมถอน: บันทึกข้อมูลรับเงินแล้ว และแอดมินอนุมัติการยืนยันตัวตนแล้ว */
  const setupReady = profileReady && identityApproved;
  /** ยังไม่พร้อมและไม่ได้รอแอดมินตรวจ → ทำให้ปุ่มตั้งค่าเป็นปุ่มหลัก */
  const settingsNeeded = !setupReady && identityStatus !== 'pending';

  const pendingRows = useMemo(
    () => list.filter((p) => p.status === 'pending' || p.status === 'approved'),
    [list],
  );
  const pendingAmount = useMemo(
    () => pendingRows.reduce((s, p) => s + p.amount, 0),
    [pendingRows],
  );
  const paidAmount = useMemo(
    () => list.filter((p) => p.status === 'paid').reduce((s, p) => s + p.amount, 0),
    [list],
  );

  const filtered = useMemo(() => {
    return list.filter((p) => {
      if (statusFilter !== 'all' && p.status !== statusFilter) return false;
      if (typeFilter === 'bank' && finance?.payout_profile?.method === 'crypto') return false;
      if (typeFilter === 'crypto' && finance?.payout_profile?.method !== 'crypto') return false;
      return true;
    });
  }, [list, statusFilter, typeFilter, finance?.payout_profile?.method]);

  function setProfileField<K extends keyof WriterPayoutProfileInput>(key: K, value: WriterPayoutProfileInput[K]) {
    setProfile((prev) => {
      const next = { ...prev, [key]: value };
      if (key === 'method') {
        if (value === 'bank') {
          next.currency = 'THB';
          next.crypto_network = 'TRX';
          next.crypto_address = '';
        } else {
          next.currency = 'USDT';
          next.bank_name = THAI_BANKS[0];
          next.bank_account_number = '';
        }
      }
      return next;
    });
  }

  useEffect(() => {
    if (otpCooldown <= 0) return;
    const t = window.setTimeout(() => setOtpCooldown((s) => Math.max(0, s - 1)), 1000);
    return () => window.clearTimeout(t);
  }, [otpCooldown]);

  /** ส่งรหัสยืนยันถอนเงินไปยังอีเมลของบัญชี (โหมดทดสอบไม่ส่งจริง ใช้ MOCK_OTP) */
  async function sendWithdrawOtp(opts?: { toast?: boolean }) {
    setOtp('');
    if (isMock) {
      setOtpCooldown(OTP_RESEND_SEC);
      if (opts?.toast !== false) toast.ok(`โหมดทดสอบ: ใช้รหัส ${MOCK_OTP} เพื่อยืนยัน`);
      return;
    }
    if (!user?.email) {
      notifyCode('AUTH-003');
      return;
    }
    if (!api.requestWithdrawOtp) {
      notifyCode('SYS-015');
      return;
    }
    setBusy(true);
    try {
      await api.requestWithdrawOtp();
      setOtpCooldown(OTP_RESEND_SEC);
      if (opts?.toast !== false) toast.ok('ส่งรหัสยืนยันไปที่อีเมลของคุณแล้ว');
    } catch (err) {
      notifyError(err, { scope: 'otp' });
    } finally {
      setBusy(false);
    }
  }

  /** ตรวจรหัสยืนยันก่อนไปขั้นตอนตรวจสอบรายการถอน */
  async function confirmWithdrawOtp() {
    if (isMock) {
      if (otp !== MOCK_OTP) {
        notifyCode('AUTH-005');
        return;
      }
      setWithdrawStep(3);
      return;
    }
    if (!user?.email) {
      notifyCode('AUTH-003');
      return;
    }
    if (!api.verifyWithdrawOtp) {
      notifyCode('SYS-015');
      return;
    }
    setBusy(true);
    try {
      await api.verifyWithdrawOtp(otp);
      setWithdrawStep(3);
    } catch (err) {
      notifyError(err, { scope: 'verify_otp' });
    } finally {
      setBusy(false);
    }
  }

  function openWithdraw() {
    // บัญชีที่สมัครด้วย LINE ต้องผูกอีเมลจริงก่อน (ฐานข้อมูลบังคับซ้ำ)
    if (!isMock && !hasRealEmail(user?.email)) {
      notifyCode('AUTH-027');
      return;
    }
    if (!profileReady) {
      notifyCode('VAL-165');
      openSettings();
      return;
    }
    // ยังไม่ผ่านการอนุมัติ: รอตรวจ → แจ้งให้รอ · ไม่ผ่าน/ยังไม่ส่ง → เปิดฟอร์มให้แก้และส่งใหม่
    if (!identityApproved) {
      notifyCode(identityStatus === 'pending' ? 'PAY-214' : identityStatus === 'rejected' ? 'PAY-215' : 'PAY-213');
      if (identityStatus !== 'pending') openSettings();
      return;
    }
    setWithdrawKind('bank');
    setWithdrawStep(1);
    setAmount(Math.min(Math.max(minPayout, amount), Math.max(minPayout, withdrawable)));
    setOtp('');
    setOtpCooldown(0);
    setWithdrawOpen(true);
  }

  function openSettings() {
    // เริ่มจากข้อมูลที่เคยบันทึกไว้ (ไฟล์เอกสารเลือกใหม่เฉพาะที่ต้องการแทนที่)
    setIdForm(identityFormFromSaved(identity));
    setSettingsOpen(true);
  }

  /** บันทึกครั้งเดียว: ข้อมูลรับเงิน + ยืนยันตัวตน → ส่งเข้าคิวให้แอดมินตรวจสอบ */
  async function onSettingsSave() {
    const invalid = validatePayoutProfile(profile);
    if (invalid) {
      notifyCode(invalid);
      return;
    }
    const invalidIdentity = validateIdentityForm(idForm, identity);
    if (invalidIdentity) {
      notifyCode(invalidIdentity);
      return;
    }
    if (!api.saveWriterPayoutSettings || !api.uploadPayoutDocument) {
      notifyCode('SYS-015');
      return;
    }
    setBusy(true);
    try {
      const paths = await uploadIdentityDocs(idForm.files);
      const next = await api.saveWriterPayoutSettings({
        profile: {
          ...profile,
          bank_account_number: digitsOnly(profile.bank_account_number),
          crypto_address: profile.crypto_address.trim(),
          account_name: profile.account_name.trim(),
        },
        legal_name: idForm.name.trim(),
        birth_date: idForm.birth.iso,
        phone: idForm.phone.replace(/\D/g, ''),
        address_line: idForm.address.line.trim(),
        province: idForm.address.province,
        district: idForm.address.district,
        subdistrict: idForm.address.subdistrict,
        postcode: idForm.address.postcode,
        id_card_paths: paths.id_card,
        bank_book_paths: paths.bank_book,
      });
      setIdentity(next);
      toast.ok(
        next.status === 'approved'
          ? 'บันทึกข้อมูลการถอนแล้ว'
          : 'บันทึกแล้ว · ส่งให้แอดมินตรวจสอบ จะแจ้งถอนได้หลังอนุมัติ',
      );
      await load();
      setSettingsOpen(false);
    } catch (err) {
      notifyError(err, { scope: 'payoutIdentity' });
    } finally {
      setBusy(false);
    }
  }

  async function submitPayout() {
    if (!profileReady) {
      notifyCode('VAL-165');
      setWithdrawOpen(false);
      openSettings();
      return;
    }
    if (!identityApproved) {
      notifyCode(identityStatus === 'pending' ? 'PAY-214' : identityStatus === 'rejected' ? 'PAY-215' : 'PAY-213');
      setWithdrawOpen(false);
      return;
    }
    if (amount < minPayout || amount > maxPayout) {
      notifyCode('VAL-166', { min: minPayout.toLocaleString(), max: maxPayout.toLocaleString() });
      return;
    }
    if (amount + payoutFee > available) {
      if (payoutFee > 0) {
        notifyCode('VAL-199', {
          amount: amount.toLocaleString('th-TH'),
          total: (amount + payoutFee).toLocaleString('th-TH'),
        });
      } else {
        notifyCode('VAL-169');
      }
      return;
    }

    if (!api.requestPayout) {
      notifyCode('SYS-015');
      return;
    }
    setBusy(true);
    try {
      const bankDocId = finance?.bank_document_id?.trim() || null;
      await api.requestPayout(amount, bankDocId, newIdempotencyKey());
      toast.ok(
        payoutFee > 0
          ? `ส่งคำขอถอนแล้ว · ค่าธรรมเนียม ${payoutFee} D · รอแอดมินอนุมัติ`
          : 'ส่งคำขอถอน Diamond แล้ว · รอแอดมินอนุมัติ',
      );
      setWithdrawOpen(false);
      await load();
      refresh();
    } catch (err) {
      const code = errMessage(err);
      if (code.includes('PAYOUT_IDENTITY_REQUIRED')) {
        notifyCode('PAY-213');
        setWithdrawOpen(false);
        openSettings();
      } else if (code.includes('PAYOUT_IDENTITY_PENDING')) {
        notifyCode('PAY-214');
        setWithdrawOpen(false);
      } else if (code.includes('PAYOUT_IDENTITY_REJECTED')) {
        notifyCode('PAY-215');
        setWithdrawOpen(false);
        openSettings();
      } else if (code.includes('PAYOUT_PROFILE_REQUIRED')) {
        notifyCode('VAL-165');
        setWithdrawOpen(false);
        openSettings();
      } else if (code.includes('AUTHOR_FUNDS_HELD') || code.includes('ยอดถูกระงับ')) {
        notifyCode('PAY-202');
      } else if (code.includes('BELOW_MINIMUM') || code.includes('PAYOUT_UNAVAILABLE')) {
        notifyCode('VAL-167', { min: minPayout.toLocaleString(), max: maxPayout.toLocaleString() });
      } else if (code.includes('PAYOUT_MONTHLY_LIMIT')) {
        notifyCode('VAL-168', { fee: extraFee });
      } else if (code.includes('INSUFFICIENT') || code.includes('AVAILABLE')) notifyCode('VAL-169');
      else notifyError(err, { scope: 'payout' });
    } finally {
      setBusy(false);
    }
  }

  async function onConvertAll() {
    const n = Math.round(Number(amount) * 100) / 100;
    if (!Number.isFinite(n) || n < 0.01) {
      notifyCode('VAL-170');
      return;
    }
    setBusy(true);
    try {
      let goldOut = Math.round(n * d2gRate * 100) / 100;
      if (api.convertDiamondToGold) {
        const res = await api.convertDiamondToGold(n);
        goldOut = Number(res.gold_out ?? goldOut);
      } else if (isMock || isMockMode) {
        const res = mockDb.convertDiamondToGold(author!.user_id, n) as { gold_out?: number };
        goldOut = Number(res.gold_out ?? goldOut);
      } else {
        notifyCode('SYS-002');
        return;
      }
      toast.ok(`แลก ${n.toLocaleString()} Diamond → ${goldOut.toLocaleString()} Gold (อัตรา ${d2gRate})`);
      setWithdrawOpen(false);
      await load();
      refresh();
    } catch (err) {
      notifyError(err);
    } finally {
      setBusy(false);
    }
  }

  if (gate) return gate;

  const bankOptions = THAI_BANKS.map((b) => ({
    value: b,
    label: b,
    icon: <BankLogo name={b} />,
  }));
  const networkOptions = CRYPTO_NETWORKS.map((n) => ({ value: n, label: n }));
  const savedRows: Array<[string, string]> = !saved
    ? []
    : savedCrypto
      ? [
        ['ประเภท', 'คริปโต (USDT)'],
        ['Network', saved.crypto_network || '—'],
        ['ชื่อบัญชี', saved.account_name || '—'],
        ['Address', shortAddress(saved.crypto_address)],
      ]
      : [
        ['ประเภท', 'บัญชีธนาคาร (THB)'],
        ['ธนาคาร', saved.bank_name || '—'],
        ['ชื่อบัญชี', saved.account_name || '—'],
        ['เลขบัญชี', maskAccount(saved.bank_account_number)],
      ];

  return (
    <div className="writer-studio wp-page">
      <RealEmailNotice className="mb-3" />
      <header className="writer-page-head wp-page-head">
        <div className="writer-page-head-copy wd-dash-title">
          <IconBank size={22} />
          <div>
            <h1 className="writer-page-title">คำขอถอนเงิน</h1>
            <p className="writer-page-desc muted" style={{ margin: '4px 0 0' }}>
              ถอนได้ทันที · คอม {feePct}%
              {payoutsCap == null
                ? ` · ถอนฟรีไม่จำกัด · เดือนนี้ใช้ไป ${payoutsUsed} ครั้ง`
                : overFreeQuota
                  ? ` · โควต้าฟรีเต็มแล้ว ${freeSlotsUsed}/${payoutsCap} · ครั้งถัดไป +${extraFee} D`
                  : ` · ฟรีใช้แล้ว ${freeSlotsUsed}/${payoutsCap} ครั้งเดือนนี้`}
            </p>
          </div>
        </div>
        {d2bRate != null ? (
          <div className="wp-rate-strip wp-rate-strip-inline" role="note" aria-label="อัตราการแลกเปลี่ยน">
            <span className="wp-rate-ic" aria-hidden>
              <IconExchange size={16} />
            </span>
            <span className="wp-rate-label">อัตราการแลกเปลี่ยน</span>
            <span className="wp-rate-chips">
              <span className="wp-rate-chip">
                <IconDiamond size={14} />
                <span>1 Diamond</span>
              </span>
              <span className="wp-rate-sep" aria-hidden>:</span>
              <span className="wp-rate-chip wp-rate-chip-baht">
                <span>{d2bRate.toLocaleString('en-US', { maximumFractionDigits: 6 })} Baht</span>
              </span>
            </span>
          </div>
        ) : null}
        <div className="wp-page-actions">
          <button
            type="button"
            className={`btn ${settingsNeeded ? 'btn-primary' : 'btn-ghost'}`}
            onClick={openSettings}
          >
            <IconSettings size={16} />
            <span>ตั้งค่าข้อมูลการถอน</span>
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={openWithdraw}
            disabled={!setupReady}
            title={setupReady ? undefined : 'ต้องตั้งค่าข้อมูลการถอนและรอแอดมินอนุมัติก่อน'}
          >
            <IconDiamond size={16} />
            <span>ถอนเงิน</span>
          </button>
        </div>
      </header>

      {(isMock || isMockMode) && (
        <MockBanner>mock · บน prod ใช้ my_writer_finance + request_payout</MockBanner>
      )}

      {finance && !setupReady ? (
        <div className="wp-limit-warn" role="status">
          <span className="wp-limit-warn-ic" aria-hidden>
            <IconWarning size={20} />
          </span>
          <div className="wp-limit-warn-copy">
            <strong>
              {identityStatus === 'pending'
                ? 'รอแอดมินตรวจสอบการยืนยันตัวตน'
                : identityStatus === 'rejected'
                  ? 'การยืนยันตัวตนไม่ผ่าน'
                  : 'ยังไม่ได้ยืนยันตัวตน'}
            </strong>
            <p>
              {identityStatus === 'pending'
                ? 'ส่งข้อมูลแล้ว · จะแจ้งถอนได้หลังแอดมินอนุมัติ'
                : identityStatus === 'rejected'
                  ? `${identity?.review_note ? `${identity.review_note} · ` : ''}แก้ไขที่ “ตั้งค่าข้อมูลการถอน” แล้วบันทึกใหม่`
                  : 'กรอกที่ “ตั้งค่าข้อมูลการถอน” (ข้อมูลรับเงิน + ยืนยันตัวตน บันทึกครั้งเดียว) แอดมินต้องอนุมัติก่อนจึงจะแจ้งถอนได้'}
            </p>
          </div>
        </div>
      ) : null}

      {overFreeQuota ? (
        <div className="wp-limit-warn" role="status">
          <span className="wp-limit-warn-ic" aria-hidden>
            <IconWarning size={20} />
          </span>
          <div className="wp-limit-warn-copy">
            <strong>โควต้าถอนฟรีเต็มแล้ว ({freeSlotsUsed}/{payoutsCap} ครั้งเดือนนี้)</strong>
            <p>
              ครั้งถัดไปจะคิดค่าธรรมเนียมตามค่าที่ตั้งไว้{' '}
              <CoinAmount value={extraFee} currency="diamond" size={14} />
              {' '}ต่อครั้ง · ขั้นต่ำถอน {minPayout.toLocaleString('th-TH')}–
              {maxPayout.toLocaleString('th-TH')} D
              {!canAffordMin
                ? ` · ต้องมียอดอย่างน้อย ${minBalanceNeeded.toLocaleString('th-TH')} D จึงถอนขั้นต่ำได้`
                : ''}
            </p>
          </div>
        </div>
      ) : null}

      <section className="wp-kpi-row" aria-label="สรุปยอดถอน">
        <div className="wp-kpi">
          <div className="wp-kpi-top">
            <span className="muted">ยอดเงินคงเหลือ</span>
            <span className="wp-kpi-ic"><IconCash size={18} /></span>
          </div>
          <strong><CoinAmount value={withdrawable} currency="diamond" size={22} /></strong>
        </div>
        <div className="wp-kpi">
          <div className="wp-kpi-top">
            <span className="muted">รอดำเนินการ</span>
            <span className="wp-kpi-ic"><IconTrend size={18} /></span>
          </div>
          <strong><CoinAmount value={pendingAmount} currency="diamond" size={22} /></strong>
          <small className="muted">{pendingRows.length} รายการ</small>
        </div>
        <div className="wp-kpi">
          <div className="wp-kpi-top">
            <span className="muted">ถอนเงินทั้งหมด</span>
            <span className="wp-kpi-ic"><IconCard size={18} /></span>
          </div>
          <strong><CoinAmount value={paidAmount} currency="diamond" size={22} /></strong>
        </div>
      </section>

      <section className="ww-ov-history wp-hist">
        <h2>ประวัติการถอนเงิน</h2>
        <div className="wp-hist-tools">
          <label className="wp-hist-filter">
            <span className="muted">สถานะ</span>
            <Select
              size="sm"
              value={statusFilter}
              onChange={setStatusFilter}
              options={[
                { value: 'all', label: 'ทั้งหมด' },
                { value: 'pending', label: 'รอดำเนินการ' },
                { value: 'approved', label: 'อนุมัติแล้ว' },
                { value: 'paid', label: 'จ่ายแล้ว' },
                { value: 'rejected', label: 'ปฏิเสธ' },
              ]}
              aria-label="กรองสถานะ"
            />
          </label>
          <label className="wp-hist-filter">
            <span className="muted">ประเภท</span>
            <Select
              size="sm"
              value={typeFilter}
              onChange={setTypeFilter}
              options={[
                { value: 'all', label: 'ทั้งหมด' },
                { value: 'bank', label: 'เงินสด (Bank)' },
                { value: 'crypto', label: 'คริปโต' },
              ]}
              aria-label="กรองประเภท"
            />
          </label>
        </div>

        <div className="ww-ov-hist-table-wrap">
          <table className="ww-ov-hist-table wp-hist-table">
            <thead>
              <tr>
                <th><span className="wp-th-when"><IconClock size={14} /> เมื่อ</span></th>
                <th>ประเภท</th>
                <th>ธนาคาร</th>
                <th>บัญชี</th>
                <th>จำนวนเงิน</th>
                <th>ค่าธรรมเนียม</th>
                <th>ยอดโอนเข้าบัญชี</th>
                <th>สถานะ</th>
                <th>อนุมัติเมื่อ</th>
                <th>หมายเหตุ</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((p) => {
                const method = finance?.payout_profile?.method ?? 'bank';
                const fee = Number(p.fee_amount ?? 0);
                return (
                  <tr key={p.id}>
                    <td className="muted">{relativeTime(p.created_at)}</td>
                    <td>{method === 'crypto' ? 'คริปโต' : 'เงินสด (Bank)'}</td>
                    <td>{finance?.payout_profile?.bank_name || '—'}</td>
                    <td>
                      {finance?.payout_profile?.bank_account_number
                        ? `***${finance.payout_profile.bank_account_number.slice(-4)}`
                        : '—'}
                    </td>
                    <td><CoinAmount value={p.amount} currency="diamond" size={14} /></td>
                    <td>
                      {fee > 0
                        ? <CoinAmount value={fee} currency="diamond" size={14} />
                        : <span className="muted">ฟรี</span>}
                    </td>
                    <td>{formatBaht(payoutBaht(p.amount, p.baht_rate))}</td>
                    <td>
                      <Badge kind={statusBadgeKind(p.status)}>{statusLabel(p.status)}</Badge>
                    </td>
                    <td className="muted">
                      {p.paid_at ? relativeTime(p.paid_at) : '—'}
                    </td>
                    <td className="muted">{p.admin_notes || '—'}</td>
                  </tr>
                );
              })}
              {!filtered.length && (
                <tr>
                  <td colSpan={10} className="ww-ov-hist-empty">ไม่พบข้อมูล</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      <p className="writer-foot-note">
        <Link to="/writer/commission">เกณฑ์ระดับคอมมิชชั่น</Link>
        {' · '}
        AVAILABLE = ยอดถอนได้ทันที (ไม่มี hold)
      </p>

      {/* —— Withdraw modal —— */}
      <PayoutModal
        open={withdrawOpen}
        title="แจ้งถอนเงิน"
        onClose={() => !busy && setWithdrawOpen(false)}
        wide
      >
        <ol className="wp-steps" aria-label="ขั้นตอนถอนเงิน">
          {[
            { n: 1 as const, label: 'กรอกข้อมูล' },
            { n: 2 as const, label: 'ยืนยัน OTP' },
            { n: 3 as const, label: 'ตรวจสอบ' },
          ].map((s) => (
            <li key={s.n} className={withdrawStep === s.n ? 'on' : withdrawStep > s.n ? 'done' : ''}>
              <span>{s.n}</span>
              <em>{s.label}</em>
            </li>
          ))}
        </ol>

        {withdrawStep === 1 && (
          <>
            <div className="wp-alert">
              {payoutsCap == null
                ? `ถอนฟรีไม่จำกัดครั้ง · เดือนนี้ใช้ไป ${payoutsUsed} ครั้ง`
                : overFreeQuota
                  ? `โควต้าฟรีเต็มแล้ว ${freeSlotsUsed}/${payoutsCap} · ค่าธรรมเนียม ${extraFee} D/ครั้ง`
                  : `ถอนฟรีเดือนนี้ ${freeSlotsUsed}/${payoutsCap} ครั้ง · เกินแล้วคิดค่าธรรมเนียม ${extraFee} D/ครั้ง`}
            </div>
            <div className="wp-note">
              ยอดถอนได้คือ AVAILABLE · โอนเข้าบัญชีหลังแอดมินอนุมัติ (ไม่มี hold รายได้)
              {overFreeQuota
                ? ` · เกินโควต้าฟรี: ถอน ${minPayout.toLocaleString('th-TH')} D ต้องมีอย่างน้อย ${minBalanceNeeded.toLocaleString('th-TH')} D (รวมค่าธรรมเนียม ${payoutFee} D)`
                : ''}
            </div>
            {overFreeQuota && !canAffordMin && (
              <div className="wp-alert" style={{ marginTop: 8 }}>
                AVAILABLE {available.toLocaleString('th-TH')} D ไม่พอ — ต้องมีอย่างน้อย {minBalanceNeeded.toLocaleString('th-TH')} D จึงถอนขั้นต่ำได้
              </div>
            )}

            <div className="wp-kind" role="group" aria-label="ประเภทการถอน">
              <button
                type="button"
                className={withdrawKind === 'bank' ? 'on' : ''}
                onClick={() => setWithdrawKind('bank')}
              >
                <IconCash size={20} />
                <strong>เงินสด / คริปโต</strong>
                <span>โอนตามข้อมูลการถอนที่ตั้งค่าไว้</span>
              </button>
              <button
                type="button"
                className={withdrawKind === 'coins' ? 'on' : ''}
                onClick={() => setWithdrawKind('coins')}
              >
                <IconCoin size={20} />
                <strong>คอยน์ (Coins)</strong>
                <span>แลกเป็น Gold ในระบบ</span>
              </button>
            </div>

            {withdrawKind === 'bank' ? (
              <div className="wp-form-grid">
                <div className="field wp-field-full">
                  {profileReady && saved ? (
                    <>
                      <div className="wp-review">
                        {savedRows.map(([k, v]) => (
                          <div key={k}><span className="muted">{k}</span><strong>{v}</strong></div>
                        ))}
                      </div>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        style={{ marginTop: 8 }}
                        onClick={() => { setWithdrawOpen(false); openSettings(); }}
                      >
                        <IconSettings size={14} />
                        <span>แก้ไขข้อมูลการถอน</span>
                      </button>
                    </>
                  ) : (
                    <div className="wp-alert">
                      ยังไม่ได้ตั้งค่าข้อมูลการถอน — ต้องบันทึกช่องทางรับเงินก่อนจึงจะแจ้งถอนได้
                      <div style={{ marginTop: 8 }}>
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          onClick={() => { setWithdrawOpen(false); openSettings(); }}
                        >
                          <IconSettings size={14} />
                          <span>ตั้งค่าข้อมูลการถอน</span>
                        </button>
                      </div>
                    </div>
                  )}
                </div>
                <div className="field wp-field-full">
                  <label htmlFor="wp-amt">
                    จำนวนที่ต้องการถอน (คงเหลือ: {available.toLocaleString('th-TH')} D)
                  </label>
                  <div className="wp-amt-row">
                    <input
                      id="wp-amt"
                      type="number"
                      min={minPayout}
                      max={Math.min(maxPayout, withdrawable)}
                      value={amount}
                      onChange={(e) => setAmount(Number(e.target.value))}
                    />
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      disabled={!canAffordMin}
                      onClick={() => setAmount(Math.min(maxPayout, Math.max(minPayout, withdrawable)))}
                    >
                      ทั้งหมด
                    </button>
                  </div>
                  <p className="hint">
                    ถอนได้ {minPayout.toLocaleString('th-TH')}–{maxPayout.toLocaleString('th-TH')} D ต่อครั้ง
                    {overFreeQuota
                      ? ` · หักเพิ่มค่าธรรมเนียม ${payoutFee} D จาก AVAILABLE`
                      : ''}
                  </p>
                  {d2bRate != null && (
                    <p className="hint" style={{ marginTop: 6 }}>
                      ยอดที่จะโอน ≈ <strong>{formatBaht(payoutBaht(Number(amount) || 0, d2bRate))}</strong>
                      {' '}(อัตรา 1 Diamond : {d2bRate.toLocaleString('en-US', { maximumFractionDigits: 6 })} บาท)
                    </p>
                  )}
                  {overFreeQuota && amount >= minPayout && amount + payoutFee <= available && (
                    <p className="hint" style={{ marginTop: 6 }}>
                      แจ้งถอน {amount.toLocaleString('th-TH')} D + ค่าธรรมเนียม {payoutFee} D
                      {' = หักรวม '}
                      {totalDebit.toLocaleString('th-TH')} D
                      {' · เหลือ '}
                      {balanceAfter.toLocaleString('th-TH')} D
                    </p>
                  )}
                </div>
              </div>
            ) : (
              <div className="field">
                <label htmlFor="wp-convert">จำนวน Diamond ที่แลกเป็น Gold</label>
                <div className="wp-amt-row">
                  <input
                    id="wp-convert"
                    type="number"
                    min={1}
                    value={amount}
                    onChange={(e) => setAmount(Number(e.target.value))}
                  />
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => setAmount(Math.max(1, Math.min(maxPayout, withdrawable)))}
                  >
                    ทั้งหมด
                  </button>
                </div>
                <p className="hint">
                  อัตรา {d2gRate} Gold ต่อ 1 Diamond
                  {' · ได้ประมาณ '}
                  {(Math.round(Number(amount) * d2gRate * 100) / 100).toLocaleString()} G
                  {' · สูงสุด '}
                  {Math.min(maxPayout, withdrawable).toLocaleString()} D
                  {' · '}
                  <Link to="/wallet">ดูกระเป๋า</Link>
                </p>
              </div>
            )}

            <div className="wp-modal-actions">
              <button type="button" className="btn btn-ghost" onClick={() => setWithdrawOpen(false)}>ยกเลิก</button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => {
                  if (withdrawKind === 'coins') {
                    void onConvertAll();
                    return;
                  }
                  if (!profileReady) {
                    notifyCode('VAL-165');
                    setWithdrawOpen(false);
                    openSettings();
                    return;
                  }
                  if (amount < minPayout || amount > maxPayout) {
                    notifyCode('VAL-166', { min: minPayout.toLocaleString(), max: maxPayout.toLocaleString() });
                    return;
                  }
                  if (amount + payoutFee > available) {
                    if (payoutFee > 0) {
                      notifyCode('VAL-199', {
                        amount: amount.toLocaleString('th-TH'),
                        total: (amount + payoutFee).toLocaleString('th-TH'),
                      });
                    } else {
                      notifyCode('VAL-169');
                    }
                    return;
                  }
                  setWithdrawStep(2);
                  void sendWithdrawOtp({ toast: false });
                }}
                disabled={busy}
              >
                ดำเนินการต่อ
              </button>
            </div>
          </>
        )}

        {withdrawStep === 2 && (
          <>
            <div className="wp-note">
              ยืนยันตัวตนด้วยรหัส OTP 6 หลักที่ส่งไปยังอีเมล <strong>{user?.email ?? 'ของบัญชี'}</strong>
              {isMock && ` (โหมดทดสอบ: ใช้รหัส ${MOCK_OTP})`}
            </div>
            <div className="field">
              <label htmlFor="wp-otp">รหัส OTP</label>
              <OtpInput
                id="wp-otp"
                length={OTP_LEN}
                value={otp}
                onChange={setOtp}
                disabled={busy}
                autoFocus
                aria-label="รหัส OTP"
              />
              <div className="wp-otp-actions">
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  disabled={busy || otpCooldown > 0}
                  onClick={() => { void sendWithdrawOtp(); }}
                >
                  <IconRefresh size={16} />
                  <span>
                    {otpCooldown > 0 ? `ขอใหม่ได้ใน ${otpCooldown}s` : 'ขอรหัสใหม่'}
                  </span>
                </button>
              </div>
            </div>
            <div className="wp-modal-actions">
              <button type="button" className="btn btn-ghost" onClick={() => setWithdrawStep(1)}>ย้อนกลับ</button>
              <button
                type="button"
                className="btn btn-primary"
                disabled={busy || otp.length < OTP_LEN}
                onClick={() => { void confirmWithdrawOtp(); }}
              >
                ถัดไป
              </button>
            </div>
          </>
        )}

        {withdrawStep === 3 && (
          <>
            <div className="wp-review">
              {savedRows.map(([k, v]) => (
                <div key={k}><span className="muted">{k}</span><strong>{v}</strong></div>
              ))}
              <div><span className="muted">จำนวนที่ถอน</span><strong><CoinAmount value={amount} currency="diamond" size={16} /></strong></div>
              {payoutFee > 0 && (
                <>
                  <div>
                    <span className="muted">ค่าธรรมเนียม</span>
                    <strong><CoinAmount value={payoutFee} currency="diamond" size={16} /></strong>
                  </div>
                  <div>
                    <span className="muted">หักรวมจาก AVAILABLE</span>
                    <strong><CoinAmount value={totalDebit} currency="diamond" size={16} /></strong>
                  </div>
                  <div>
                    <span className="muted">คงเหลือหลังแจ้งถอน</span>
                    <strong><CoinAmount value={Math.max(0, balanceAfter)} currency="diamond" size={16} /></strong>
                  </div>
                </>
              )}
            </div>
            <div className="wp-modal-actions">
              <button type="button" className="btn btn-ghost" onClick={() => setWithdrawStep(2)} disabled={busy}>ย้อนกลับ</button>
              <button
                type="button"
                className="btn btn-primary"
                disabled={busy}
                onClick={() => { void submitPayout(); }}
              >
                {busy ? 'กำลังส่ง…' : 'ยืนยันถอนเงิน'}
              </button>
            </div>
          </>
        )}
      </PayoutModal>

      {/* —— Payout settings modal —— */}
      <PayoutModal
        open={settingsOpen}
        title="ตั้งค่าข้อมูลการถอน"
        onClose={() => !busy && setSettingsOpen(false)}
        wide
      >
        <div className="wp-bank-hero">
          <span className="wp-bank-hero-ic" aria-hidden><IconSettings size={20} /></span>
          <div className="wp-bank-hero-copy">
            <strong>บันทึกครั้งเดียว: ข้อมูลรับเงิน + ยืนยันตัวตน</strong>
            <p>ส่งให้แอดมินตรวจสอบและอนุมัติก่อน จึงจะแจ้งถอนได้ · ไม่เก็บเลขบัตรประชาชน</p>
          </div>
        </div>

        <div className="wp-kind" role="group" aria-label="ช่องทางรับเงิน">
          <button
            type="button"
            className={profile.method === 'bank' ? 'on' : ''}
            onClick={() => setProfileField('method', 'bank')}
          >
            <IconBank size={20} />
            <strong>บัญชีธนาคาร</strong>
            <span>สกุลเงิน THB</span>
          </button>
          <button
            type="button"
            className={profile.method === 'crypto' ? 'on' : ''}
            onClick={() => setProfileField('method', 'crypto')}
          >
            <IconCoin size={20} />
            <strong>คริปโตเคอร์เรนซี</strong>
            <span>สกุลเงิน USDT</span>
          </button>
        </div>

        <div className="wp-form-grid">
          <div className="field">
            <label htmlFor="wp-set-currency">สกุลเงิน</label>
            <TextInput
              id="wp-set-currency"
              value={profile.method === 'crypto' ? 'USDT' : 'THB'}
              readOnly
              aria-label="สกุลเงิน"
            />
          </div>
          {profile.method === 'bank' ? (
            <div className="field">
              <label>ธนาคาร</label>
              <Select
                size="sm"
                value={profile.bank_name}
                onChange={(v) => setProfileField('bank_name', v)}
                options={bankOptions}
                aria-label="ธนาคาร"
              />
            </div>
          ) : (
            <div className="field">
              <label>Network</label>
              <Select
                size="sm"
                value={profile.crypto_network}
                onChange={(v) => setProfileField('crypto_network', v as CryptoNetwork)}
                options={networkOptions}
                aria-label="Network"
              />
            </div>
          )}
          <div className="field">
            <label htmlFor="wp-set-name">ชื่อบัญชี</label>
            <TextInput
              id="wp-set-name"
              value={profile.account_name}
              onChange={(e) => setProfileField('account_name', e.target.value)}
              placeholder={profile.method === 'bank' ? 'ชื่อ-นามสกุลตามสมุดบัญชี' : 'ชื่อเจ้าของบัญชี / วอลเล็ต'}
              maxLength={120}
            />
          </div>
          {profile.method === 'bank' ? (
            <div className="field">
              <label htmlFor="wp-set-no">เลขบัญชี</label>
              <TextInput
                id="wp-set-no"
                inputMode="numeric"
                value={profile.bank_account_number}
                onChange={(e) => setProfileField('bank_account_number', digitsOnly(e.target.value).slice(0, 15))}
                placeholder="กรอกเลขบัญชี (8–15 หลัก)"
              />
            </div>
          ) : (
            <div className="field">
              <label htmlFor="wp-set-addr">Address</label>
              <TextInput
                id="wp-set-addr"
                value={profile.crypto_address}
                onChange={(e) => setProfileField('crypto_address', e.target.value.trim())}
                placeholder="วางที่อยู่วอลเล็ต"
                spellCheck={false}
                autoComplete="off"
              />
            </div>
          )}
        </div>

        <p className="hint">
          ถอนได้ {settingsMin.toLocaleString('th-TH')}–{maxPayout.toLocaleString('th-TH')} D ต่อครั้ง
          {profile.method === 'crypto' ? ' · โอนเป็น USDT ตาม Network ที่เลือก ตรวจสอบ Address ให้ถูกต้องก่อนบันทึก' : ''}
        </p>

        <PayoutIdentityFields value={idForm} onChange={setIdForm} saved={identity} busy={busy} />

        <div style={{ height: 16 }} />

        <Checkbox
          checked={profile.accept_terms}
          onChange={(on) => setProfileField('accept_terms', on)}
          className="writer-terms auth-adult-check"
          aria-label="ยอมรับข้อตกลง"
        >
          ยอมรับ{' '}
          <button
            type="button"
            className="wp-terms-link"
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setTermsOpen(true);
            }}
          >
            ข้อตกลงและเงื่อนไขการถอนเงิน
          </button>
          <span className="muted" style={{ display: 'block', marginTop: 4, fontSize: 12 }}>
            {PAYOUT_TERMS_TEXT}
          </span>
        </Checkbox>

        <div className="wp-modal-actions">
          <button type="button" className="btn btn-ghost" onClick={() => setSettingsOpen(false)} disabled={busy}>
            ยกเลิก
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={busy || !profile.accept_terms}
            onClick={() => { void onSettingsSave(); }}
          >
            {busy ? 'กำลังบันทึก…' : 'บันทึกข้อมูล'}
          </button>
        </div>
      </PayoutModal>
      <PayoutModal
        open={termsOpen}
        title="ข้อตกลงและเงื่อนไขการถอนเงิน"
        onClose={() => setTermsOpen(false)}
      >
        <div className="wp-terms-body">
          <p>{PAYOUT_TERMS_TEXT}</p>
          <ul>
            <li>ข้อมูลบัญชี/วอลเล็ตต้องเป็นของเจ้าของบัญชี Creator เท่านั้น</li>
            <li>แพลตฟอร์มโอนตามช่องทางที่ระบุหลังแอดมินอนุมัติ</li>
            <li>ต้องยืนยันตัวตนด้วยสำเนาบัตรประชาชนและสำเนาสมุดบัญชี (เซ็นรับรองว่าใช้สำหรับการยืนยันตัวกับ Stock Comic เท่านั้น) ก่อนขอถอนเงิน · เอกสารไม่เผยแพร่สาธารณะ</li>
            <li>ข้อมูลบัญชี/วอลเล็ตใช้เพื่อการโอนเงินเท่านั้นและไม่เผยแพร่สาธารณะ</li>
            <li>หากข้อมูลไม่ถูกต้องหรือมีข้อสงสัย แพลตฟอร์มอาจปฏิเสธหรือระงับการถอน</li>
            <li>การใช้งานต่อเนื่องถือว่ายอมรับเงื่อนไขฉบับล่าสุดของระบบถอนเงิน</li>
          </ul>
        </div>
        <div className="wp-modal-actions">
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => {
              setProfileField('accept_terms', true);
              setTermsOpen(false);
            }}
          >
            ยอมรับและปิด
          </button>
        </div>
      </PayoutModal>
    </div>
  );
}
