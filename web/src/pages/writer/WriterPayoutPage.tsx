import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Link, useOutletContext } from 'react-router-dom';
import { Badge } from '../../components/Badge';
import { Checkbox } from '../../components/Checkbox';
import { CoinAmount } from '../../components/CoinAmount';
import { MockBanner } from '../../components/MockBanner';
import { OtpInput } from '../../components/OtpInput';
import { Select } from '../../components/Select';
import { toast } from '../../components/Toast';
import { useApp, errMessage } from '../../context/AppContext';
import type { AdminPayoutRow, WriterFinanceInfo } from '../../lib/api';
import { bankLogoSrc } from '../../lib/bankLogos';
import { relativeTime } from '../../lib/format';
import { optimizeImageFile } from '../../lib/optimizeImage';
import { api, getSupabase, isMockMode, newIdempotencyKey } from '../../lib/supabase';
import type { AuthorRecord } from '../../lib/types';
import { mockDb } from '../../lib/mock/store';
import { PAYOUT_EXTRA_FEE_DIAMOND } from '../../lib/economy/achievements';
import {
  PAYOUT_BANK_MIN,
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
  IconRefresh,
  IconTrend,
  IconUpload,
  IconWarning,
  IconX,
} from '../../components/icons';
import { requireApprovedAuthor } from './WriterLayout';

const OTP_LEN = 4;
const OTP_RESEND_SEC = 30;

function newOtpRef() {
  const n = Math.floor(100000 + Math.random() * 900000);
  return `RT-${n}`;
}

type KycDoc = {
  previewUrl: string;
  blob: Blob;
  mime: string;
  name: string;
  bytes: number;
};

function BankLogo({ name }: { name: string }) {
  const src = bankLogoSrc(name);
  if (!src) return <IconBank size={14} />;
  return <img src={src} alt="" width={20} height={20} loading="lazy" />;
}

/** KYC bucket allows jpeg/png/pdf — prefer smallest jpeg for photos. */
async function compressKycImage(file: File): Promise<KycDoc> {
  const out = await optimizeImageFile(file, {
    maxEdge: 1600,
    maxBytes: 700_000,
    quality: 0.8,
  });
  let blob = out.blob;
  let mime = out.mime;
  let previewUrl = out.dataUrl;

  if (mime === 'image/webp' || mime === 'image/gif') {
    const bmp = await createImageBitmap(blob);
    const canvas = document.createElement('canvas');
    canvas.width = bmp.width;
    canvas.height = bmp.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('ไม่สามารถแปลงรูปได้');
    ctx.drawImage(bmp, 0, 0);
    bmp.close();
    const jpeg = await new Promise<Blob | null>((resolve) => {
      canvas.toBlob((b) => resolve(b), 'image/jpeg', 0.82);
    });
    if (!jpeg) throw new Error('ไม่สามารถแปลงเป็น JPEG ได้');
    blob = jpeg;
    mime = 'image/jpeg';
    previewUrl = URL.createObjectURL(jpeg);
  }

  const ext = mime.includes('png') ? 'png' : 'jpg';
  return {
    previewUrl,
    blob,
    mime,
    name: `${file.name.replace(/\.[^.]+$/, '') || 'doc'}.${ext}`,
    bytes: blob.size,
  };
}

function formatBytes(n: number) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

function DocUploadField({
  label,
  hint,
  doc,
  busy,
  onPick,
  onClear,
}: {
  label: string;
  hint: string;
  doc: KycDoc | null;
  busy?: boolean;
  onPick: (file: File) => void;
  onClear: () => void;
}) {
  const inputId = `wp-doc-${label.replace(/\s+/g, '-')}`;
  return (
    <div className="wp-doc-field">
      <span className="field-label">{label}</span>
      {doc ? (
        <div className="wp-doc-preview">
          <img src={doc.previewUrl} alt="" />
          <div className="wp-doc-meta">
            <strong>{doc.name}</strong>
            <span className="muted">{formatBytes(doc.bytes)} · ย่อแล้ว</span>
            <button type="button" className="btn btn-ghost btn-sm" onClick={onClear} disabled={busy}>
              ลบรูป
            </button>
          </div>
        </div>
      ) : (
        <label htmlFor={inputId} className={`wp-doc-drop${busy ? ' is-busy' : ''}`}>
          <IconUpload size={22} />
          <strong>คลิกเพื่อแนบรูป</strong>
          <span className="muted">{hint}</span>
          <input
            id={inputId}
            type="file"
            accept="image/*"
            disabled={busy}
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (f) onPick(f);
            }}
          />
        </label>
      )}
    </div>
  );
}

const DEFAULT_MAX_PAYOUT = 20000;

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
  const { refresh, isMock } = useApp();
  const gate = requireApprovedAuthor(author);
  const [finance, setFinance] = useState<WriterFinanceInfo | null>(null);
  const [list, setList] = useState<AdminPayoutRow[]>([]);
  const [profile, setProfile] = useState<WriterPayoutProfileInput>(emptyPayoutProfile());
  const [amount, setAmount] = useState(PAYOUT_BANK_MIN);
  const [busy, setBusy] = useState(false);
  const [statusFilter, setStatusFilter] = useState('all');
  const [typeFilter, setTypeFilter] = useState('all');

  const [withdrawOpen, setWithdrawOpen] = useState(false);
  const [bankOpen, setBankOpen] = useState(false);
  const [withdrawStep, setWithdrawStep] = useState<WithdrawStep>(1);
  const [withdrawKind, setWithdrawKind] = useState<WithdrawKind>('bank');
  const [bankReason, setBankReason] = useState('');
  const [bankConfirm, setBankConfirm] = useState(false);
  const [idDoc, setIdDoc] = useState<KycDoc | null>(null);
  const [bookDoc, setBookDoc] = useState<KycDoc | null>(null);
  const [termsOpen, setTermsOpen] = useState(false);
  const [otp, setOtp] = useState('');
  const [otpRef, setOtpRef] = useState(() => newOtpRef());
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
      toast.error(errMessage(e));
    }
  }

  useEffect(() => {
    if (!author) return;
    void load();
  }, [author?.id]);

  const ach = finance?.achievement;
  const feePct = ach ? (ach.fee_bps / 100).toFixed(0) : '15';
  const methodMin = payoutMinForMethod(finance?.payout_profile?.method ?? profile.method);
  const platformMin = finance?.platform_minimum_payout ?? PAYOUT_BANK_MIN;
  const minPayout = Math.max(ach?.payout_min ?? platformMin, platformMin, methodMin);
  const d2gRate = finance?.diamond_to_gold_rate ?? 1;
  const maxPayout = ach?.payout_max ?? DEFAULT_MAX_PAYOUT;
  const payoutsLeft = ach?.payouts_per_month == null
    ? null
    : Math.max(0, ach.payouts_per_month - (ach.payouts_used_this_month ?? 0));
  const payoutsUsed = ach?.payouts_used_this_month ?? 0;
  const payoutsCap = ach?.payouts_per_month ?? null;
  /** Free slots filled this month (clamped to cap so UI never shows 2/1). */
  const freeSlotsUsed = payoutsCap == null ? payoutsUsed : Math.min(payoutsUsed, payoutsCap);
  const overFreeQuota = payoutsCap != null && payoutsLeft === 0;
  const extraFee = finance?.payout_extra_fee ?? PAYOUT_EXTRA_FEE_DIAMOND;
  const payoutFee = overFreeQuota ? extraFee : 0;
  const available = finance?.available ?? 0;
  /** Max requestable amount after reserving fee (e.g. 500 avail → withdrawable 480 when fee 20). */
  const withdrawable = Math.max(0, available - payoutFee);
  const minBalanceNeeded = minPayout + payoutFee;
  const canAffordMin = available >= minBalanceNeeded;
  const totalDebit = Math.round((Number(amount) + payoutFee) * 100) / 100;
  const balanceAfter = Math.round((available - totalDebit) * 100) / 100;
  const profileReady = Boolean(
    finance?.payout_profile_complete
      || (profile.account_name.trim() && digitsOnly(profile.bank_account_number).length >= 8),
  );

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

  function issueOtp(opts?: { toast?: boolean }) {
    setOtp('');
    setOtpRef(newOtpRef());
    setOtpCooldown(OTP_RESEND_SEC);
    if (opts?.toast !== false) {
      toast.ok('ส่งรหัส OTP แล้ว (โหมดทดสอบ: ใส่เลขใดก็ได้ 4 หลัก)');
    }
  }

  function openWithdraw() {
    setWithdrawKind('bank');
    setWithdrawStep(1);
    setAmount(Math.min(Math.max(minPayout, amount), Math.max(minPayout, withdrawable)));
    setOtp('');
    setOtpCooldown(0);
    setWithdrawOpen(true);
  }

  function openBankChange() {
    setBankReason('');
    setBankConfirm(false);
    setIdDoc(null);
    setBookDoc(null);
    setBankOpen(true);
  }

  async function pickKycDoc(kind: 'id' | 'book', file: File) {
    try {
      const doc = await compressKycImage(file);
      if (kind === 'id') setIdDoc(doc);
      else setBookDoc(doc);
      toast.ok(`ย่อรูปแล้ว (${formatBytes(doc.bytes)})`);
    } catch (e) {
      toast.error(errMessage(e) || 'แนบรูปไม่สำเร็จ');
    }
  }

  async function uploadKycBlob(kind: 'id' | 'book', doc: KycDoc, userId: string) {
    const ext = doc.mime.includes('png') ? 'png' : 'jpg';
    const path = `${userId}/${kind}-${crypto.randomUUID()}.${ext}`;
    const client = getSupabase();
    if (!client) {
      // mock / offline — keep a stable path for upsertBankDocument
      return `mock/${path}`;
    }
    const { error } = await client.storage.from('author-kyc').upload(path, doc.blob, {
      contentType: doc.mime,
      upsert: false,
    });
    if (error) throw new Error(error.message);
    return path;
  }

  async function onSaveProfile(opts?: { bankBookPath?: string }) {
    const invalid = validatePayoutProfile(profile);
    if (invalid) {
      toast.error(invalid);
      return false;
    }
    if (!api.upsertPayoutProfile) {
      toast.error('API โปรไฟล์รับเงินยังไม่พร้อม');
      return false;
    }
    setBusy(true);
    try {
      if (opts?.bankBookPath && api.upsertBankDocument) {
        await api.upsertBankDocument(opts.bankBookPath);
      }
      await api.upsertPayoutProfile({
        ...profile,
        bank_account_number: digitsOnly(profile.bank_account_number),
        crypto_address: profile.crypto_address.trim(),
        account_name: profile.account_name.trim(),
      });
      toast.ok('บันทึกช่องทางถอนเงินแล้ว');
      await load();
      return true;
    } catch (err) {
      toast.error(errMessage(err));
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function submitPayout() {
    if (!profileReady) {
      toast.error('บันทึกช่องทางถอนเงินก่อนขอถอน');
      setWithdrawOpen(false);
      openBankChange();
      return;
    }
    if (amount < minPayout || amount > maxPayout) {
      toast.error(`ถอนได้ ${minPayout.toLocaleString()}–${maxPayout.toLocaleString()} Diamond`);
      return;
    }
    if (amount + payoutFee > available) {
      toast.error(
        payoutFee > 0
          ? `AVAILABLE ไม่พอ — ถอน ${amount.toLocaleString('th-TH')} D ต้องมีอย่างน้อย ${(amount + payoutFee).toLocaleString('th-TH')} D`
          : 'Diamond ที่ถอนได้ไม่พอ',
      );
      return;
    }

    if (!api.requestPayout) {
      toast.error('API ขอถอนยังไม่พร้อม');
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
      if (code.includes('PAYOUT_PROFILE_REQUIRED')) {
        toast.error('บันทึกช่องทางถอนเงินก่อนขอถอน');
        setWithdrawOpen(false);
        openBankChange();
      } else if (code.includes('AUTHOR_FUNDS_HELD') || code.includes('ยอดถูกระงับ')) {
        toast.error('ยอดถูกระงับชั่วคราว — มีผลงานที่ถูกระงับหรือ takedown อยู่ ติดต่อแอดมิน');
      } else if (code.includes('BELOW_MINIMUM') || code.includes('PAYOUT_UNAVAILABLE')) {
        toast.error(`ถอนได้ ${minPayout.toLocaleString()}–${maxPayout.toLocaleString()} Diamond หรือ AVAILABLE ไม่พอ`);
      } else if (code.includes('PAYOUT_MONTHLY_LIMIT')) {
        toast.error(`เกินโควต้าฟรี — ต้องมี AVAILABLE พอสำหรับค่าธรรมเนียม ${extraFee} D`);
      } else if (code.includes('INSUFFICIENT') || code.includes('AVAILABLE')) toast.error('Diamond / AVAILABLE ไม่พอ');
      else toast.error(code || 'ขอถอนไม่สำเร็จ');
    } finally {
      setBusy(false);
    }
  }

  async function onConvertAll() {
    const n = Math.round(Number(amount) * 100) / 100;
    if (!Number.isFinite(n) || n < 0.01) {
      toast.error('ใส่จำนวนที่ต้องการแลก (ขั้นต่ำ 0.01)');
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
        toast.error('ระบบแลก Diamond→Gold ยังไม่พร้อม');
        return;
      }
      toast.ok(`แลก ${n.toLocaleString()} Diamond → ${goldOut.toLocaleString()} Gold (อัตรา ${d2gRate})`);
      setWithdrawOpen(false);
      await load();
      refresh();
    } catch (err) {
      toast.error(errMessage(err) || 'แลกไม่สำเร็จ — Diamond ที่ถอนได้ไม่พอ');
    } finally {
      setBusy(false);
    }
  }

  async function onBankSave() {
    if (!bankConfirm) {
      toast.error('กรุณายืนยันความถูกต้องของข้อมูล');
      return;
    }
    if (bankReason.trim().length < 5) {
      toast.error('กรุณาระบุเหตุผลอย่างน้อย 5 ตัวอักษ');
      return;
    }
    if (!idDoc || !bookDoc) {
      toast.error('แนบสำเนาบัตรประชาชนและสำเนาสมุดบัญชี');
      return;
    }
    const userId = author?.user_id || 'writer';
    setBusy(true);
    try {
      await uploadKycBlob('id', idDoc, userId);
      const bookPath = await uploadKycBlob('book', bookDoc, userId);
      setBusy(false);
      const ok = await onSaveProfile({ bankBookPath: bookPath });
      if (ok) setBankOpen(false);
    } catch (err) {
      toast.error(errMessage(err) || 'อัปโหลดเอกสารไม่สำเร็จ');
      setBusy(false);
    }
  }

  if (gate) return gate;

  const bankOptions = THAI_BANKS.map((b) => ({
    value: b,
    label: b,
    icon: <BankLogo name={b} />,
  }));

  return (
    <div className="writer-studio wp-page">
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
        <div className="wp-page-actions">
          <button type="button" className="btn btn-ghost" onClick={openBankChange}>
            <IconBank size={16} />
            <span>ขอเปลี่ยนข้อมูลธนาคาร</span>
          </button>
          <button type="button" className="btn btn-primary" onClick={openWithdraw}>
            <IconDiamond size={16} />
            <span>ถอนเงิน</span>
          </button>
        </div>
      </header>

      {(isMock || isMockMode) && (
        <MockBanner>mock · บน prod ใช้ my_writer_finance + request_payout</MockBanner>
      )}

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
                    <td><CoinAmount value={p.amount} currency="diamond" size={14} /></td>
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
                <strong>เงินสด (Bank)</strong>
                <span>โอนเข้าบัญชีธนาคาร</span>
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
                <div className="field">
                  <label htmlFor="wp-acc-name">ชื่อบัญชี</label>
                  <input
                    id="wp-acc-name"
                    value={profile.account_name}
                    onChange={(e) => setProfileField('account_name', e.target.value)}
                    placeholder="กรอกชื่อบัญชี"
                  />
                </div>
                <div className="field">
                  <label htmlFor="wp-acc-no">เลขบัญชี</label>
                  <input
                    id="wp-acc-no"
                    inputMode="numeric"
                    value={profile.bank_account_number}
                    onChange={(e) => setProfileField('bank_account_number', digitsOnly(e.target.value).slice(0, 15))}
                    placeholder="กรอกเลขบัญชี"
                  />
                </div>
                <div className="field">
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
                  if (!profile.account_name.trim() || digitsOnly(profile.bank_account_number).length < 8) {
                    toast.error('กรอกชื่อบัญชีและเลขบัญชีให้ครบ');
                    return;
                  }
                  if (amount < minPayout || amount > maxPayout) {
                    toast.error(`ถอนได้ ${minPayout.toLocaleString()}–${maxPayout.toLocaleString()} Diamond`);
                    return;
                  }
                  if (amount + payoutFee > available) {
                    toast.error(
                      payoutFee > 0
                        ? `AVAILABLE ไม่พอ — ถอน ${amount.toLocaleString('th-TH')} D ต้องมีอย่างน้อย ${(amount + payoutFee).toLocaleString('th-TH')} D`
                        : 'Diamond ที่ถอนได้ไม่พอ',
                    );
                    return;
                  }
                  issueOtp({ toast: false });
                  setWithdrawStep(2);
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
              ยืนยันตัวตนด้วยรหัส OTP ที่ส่งไปยังช่องทางติดต่อในโปรไฟล์ (โหมดทดสอบ: ใส่รหัสใดก็ได้ 4 หลัก)
            </div>
            <div className="wp-otp-meta">
              <span className="muted">เลขอ้างอิง</span>
              <strong className="wp-otp-ref">{otpRef}</strong>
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
                  onClick={() => issueOtp()}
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
                onClick={() => setWithdrawStep(3)}
              >
                ถัดไป
              </button>
            </div>
          </>
        )}

        {withdrawStep === 3 && (
          <>
            <div className="wp-review">
              <div><span className="muted">ประเภท</span><strong>เงินสด (Bank)</strong></div>
              <div><span className="muted">ธนาคาร</span><strong>{profile.bank_name}</strong></div>
              <div><span className="muted">ชื่อบัญชี</span><strong>{profile.account_name}</strong></div>
              <div><span className="muted">เลขบัญชี</span><strong>{profile.bank_account_number}</strong></div>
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

      {/* —— Bank change modal —— */}
      <PayoutModal
        open={bankOpen}
        title="ส่งคำร้องขอเปลี่ยนข้อมูลธนาคาร"
        onClose={() => !busy && setBankOpen(false)}
        wide
      >
        <div className="wp-bank-hero">
          <span className="wp-bank-hero-ic" aria-hidden><IconBank size={20} /></span>
          <div className="wp-bank-hero-copy">
            <strong>เปลี่ยนบัญชีได้ไม่เกิน 2 ครั้งใน 30 วัน</strong>
            <p>แอดมินจะตรวจสอบเอกสารก่อนเปิดใช้งานช่องทางใหม่</p>
          </div>
        </div>

        <div className="wp-form-grid">
          <div className="field wp-field-full">
            <label>ธนาคาร</label>
            <Select
              size="sm"
              value={profile.bank_name}
              onChange={(v) => setProfileField('bank_name', v)}
              options={bankOptions}
              aria-label="ธนาคาร"
            />
          </div>
          <div className="field">
            <label htmlFor="wp-bank-name">ชื่อ-นามสกุล (ตามสมุดบัญชี)</label>
            <input
              id="wp-bank-name"
              value={profile.account_name}
              onChange={(e) => setProfileField('account_name', e.target.value)}
              placeholder="เช่น นายสมชาย ใจดี"
            />
          </div>
          <div className="field">
            <label htmlFor="wp-bank-no">เลขบัญชี</label>
            <input
              id="wp-bank-no"
              inputMode="numeric"
              value={profile.bank_account_number}
              onChange={(e) => setProfileField('bank_account_number', digitsOnly(e.target.value).slice(0, 15))}
              placeholder="กรอกเลขบัญชี"
            />
          </div>
          <div className="field wp-field-full">
            <label htmlFor="wp-bank-reason">เหตุผล / รายละเอียด</label>
            <textarea
              id="wp-bank-reason"
              rows={4}
              maxLength={1000}
              value={bankReason}
              onChange={(e) => setBankReason(e.target.value)}
              placeholder="เช่น เปลี่ยนชื่อ · ปิด/เปิดบัญชี · สะกดชื่อผิด"
            />
            <p className="hint" style={{ textAlign: 'right' }}>{bankReason.length}/1000</p>
          </div>
        </div>

        <div className="wp-doc-grid">
          <DocUploadField
            label="สำเนาบัตรประชาชน"
            hint="JPG/PNG/WEBP · ระบบจะย่อให้อัตโนมัติ"
            doc={idDoc}
            busy={busy}
            onPick={(f) => { void pickKycDoc('id', f); }}
            onClear={() => setIdDoc(null)}
          />
          <DocUploadField
            label="สำเนาสมุดบัญชี"
            hint="หน้าแรกที่มีชื่อ–เลขบัญชี · ย่อรูปให้อัตโนมัติ"
            doc={bookDoc}
            busy={busy}
            onPick={(f) => { void pickKycDoc('book', f); }}
            onClear={() => setBookDoc(null)}
          />
        </div>
        <p className="hint wp-doc-hint">
          แนะนำให้เขียนกำกับลงในรูปว่า “สำเนาถูกต้อง” และ “ใช้สำหรับการถอนเงิน Readtoon.com” พร้อมวันที่และลายเซ็น
        </p>

        <Checkbox
          checked={bankConfirm}
          onChange={setBankConfirm}
          className="writer-terms auth-adult-check"
          aria-label="ยืนยันข้อมูลบัญชี"
        >
          ข้าพเจ้ายืนยันว่าข้อมูลถูกต้อง และใช้สำหรับการถอนเงินผ่านระบบเท่านั้น
          <span className="muted" style={{ display: 'block', marginTop: 4, fontSize: 12 }}>
            {PAYOUT_TERMS_TEXT}
          </span>
        </Checkbox>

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
        </Checkbox>

        <div className="wp-modal-actions">
          <button type="button" className="btn btn-ghost" onClick={() => setBankOpen(false)} disabled={busy}>
            ยกเลิก
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={busy || !profile.accept_terms}
            onClick={() => { void onBankSave(); }}
          >
            {busy ? 'กำลังบันทึก…' : 'บันทึกช่องทาง'}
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
            <li>การแนบเอกสารใช้เพื่อยืนยันตัวตนและบัญชี · ไม่เผยแพร่สาธารณะ</li>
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
