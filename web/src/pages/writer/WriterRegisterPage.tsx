import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, Navigate, useNavigate, useOutletContext } from 'react-router-dom';
import { Badge } from '../../components/Badge';
import { BrandLogo } from '../../components/BrandAssets';
import { RealEmailNotice } from '../../components/RealEmailNotice';
import { hasRealEmail } from '../../lib/realEmail';
import { IconBack, IconCheck, IconUserPlus } from '../../components/icons';
import { ThemeToggle } from '../../components/ThemeToggle';
import { Topbar } from '../../components/Topbar';
import { toast } from '../../components/Toast';
import { useApp } from '../../context/AppContext';
import { PRODUCT_NAME } from '../../lib/brand';
import { profilePathFor } from '../../lib/profileSlug';
import { api } from '../../lib/supabase';
import { LEGAL_PAGE_DEFAULTS, isPlaceholderLegalBody } from '../../lib/legalDefaults';
import { sanitizeRichHtml } from '../../lib/richText';
import type { AuthorRecord, LegalPageDoc } from '../../lib/types';
import { validateLightApply } from '../../lib/writerApply';
import { isEmailLike, normalizePenName, penNameProblem } from '../../lib/penName';
import {
  hasAcceptedWriterPolicy,
  markWriterPolicyAccepted,
} from '../../lib/writerPolicy';
import { notifyError, notifyCode } from '../../lib/errors';

const SUCCESS_REDIRECT_MS = 2200;

function statusKind(status: string): 'ok' | 'note' | 'danger' {
  if (status === 'approved') return 'ok';
  if (status === 'pending') return 'note';
  return 'danger';
}

function statusLabel(status: string): string {
  if (status === 'approved') return 'อนุมัติแล้ว';
  if (status === 'pending') return 'รอการอนุมัติ';
  if (status === 'rejected') return 'ไม่ผ่าน';
  if (status === 'suspended') return 'ระงับ';
  return status;
}

type Step = 'policy' | 'form';

export function WriterRegisterPage() {
  const { user } = useApp();
  const nav = useNavigate();
  const { author: ctxAuthor, refreshAuthor } = useOutletContext<{
    author?: AuthorRecord;
    refreshAuthor?: () => void;
  }>();
  const author = ctxAuthor;
  const [step, setStep] = useState<Step>('policy');
  // Account names often default to the e-mail; never prefill that as a (public) pen name.
  const [name, setName] = useState(() => {
    const initial = user?.display_name ?? '';
    return isEmailLike(initial) ? '' : initial;
  });
  const [marketingCode, setMarketingCode] = useState('');
  const [portfolioUrl, setPortfolioUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [successOpen, setSuccessOpen] = useState(false);
  const [scrolledEnd, setScrolledEnd] = useState(false);
  const [policyDoc, setPolicyDoc] = useState<LegalPageDoc>(() => LEGAL_PAGE_DEFAULTS.writer);
  const policyRef = useRef<HTMLDivElement>(null);
  const policyVersion = policyDoc.version || LEGAL_PAGE_DEFAULTS.writer.version;

  const mePath = user ? profilePathFor(user) : '/me';
  const profileUrl = useMemo(() => {
    if (!user || typeof window === 'undefined') return '';
    return `${window.location.origin}${profilePathFor(user)}`;
  }, [user]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const row = await api.getLegalPage?.('writer');
        if (cancelled) return;
        const fallback = LEGAL_PAGE_DEFAULTS.writer;
        if (!row) {
          setPolicyDoc(fallback);
          return;
        }
        if (isPlaceholderLegalBody(row.body_html)) {
          setPolicyDoc({
            ...fallback,
            title: row.title || fallback.title,
            version: row.version || fallback.version,
            effective_label: row.effective_label || fallback.effective_label,
            updated_at: row.updated_at,
          });
        } else {
          setPolicyDoc(row);
        }
      } catch {
        if (!cancelled) setPolicyDoc(LEGAL_PAGE_DEFAULTS.writer);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (author?.status === 'rejected') {
      setStep('policy');
      return;
    }
    if (!author && hasAcceptedWriterPolicy(policyVersion)) setStep('form');
  }, [author?.status, author?.id, policyVersion]);

  useEffect(() => {
    const el = policyRef.current;
    if (!el || step !== 'policy') return;

    function check() {
      if (!el) return;
      const atEnd = el.scrollTop + el.clientHeight >= el.scrollHeight - 12;
      setScrolledEnd(atEnd || el.scrollHeight <= el.clientHeight + 4);
    }

    check();
    el.addEventListener('scroll', check, { passive: true });
    window.addEventListener('resize', check);
    return () => {
      el.removeEventListener('scroll', check);
      window.removeEventListener('resize', check);
    };
  }, [step, policyDoc.body_html]);

  useEffect(() => {
    if (!successOpen || !user) return;
    const t = window.setTimeout(() => {
      nav(profilePathFor(user), { replace: true });
    }, SUCCESS_REDIRECT_MS);
    return () => window.clearTimeout(t);
  }, [successOpen, user, nav]);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    const payload = {
      display_name: name,
      marketing_code: marketingCode,
      portfolio_url: portfolioUrl,
      accept_terms: true,
    };
    const invalid = validateLightApply(payload);
    if (invalid) {
      notifyCode(invalid);
      return;
    }
    const penProblem = penNameProblem(name);
    if (penProblem) {
      toast.error(penProblem);
      return;
    }
    payload.display_name = normalizePenName(name);
    setBusy(true);
    try {
      await api.applyAuthor(payload);
      setDone(true);
      setSuccessOpen(true);
      refreshAuthor?.();
    } catch (err) {
      notifyError(err);
    } finally {
      setBusy(false);
    }
  }

  const pending = done || author?.status === 'pending';
  const approved = author?.status === 'approved';
  const rejected = author?.status === 'rejected';
  const showApplyForm = ((!author && !done) || rejected) && step === 'form';
  const showPolicy = ((!author && !done) || rejected) && step === 'policy';
  const canSubmit = Boolean(
    hasRealEmail(user?.email)
    && name.trim()
    && marketingCode.trim()
    && portfolioUrl.trim()
    && !busy,
  );

  if (approved) {
    return <Navigate to="/writer" replace />;
  }

  const heroTitle = pending
    ? 'รอการอนุมัติ'
    : showPolicy
      ? 'ข้อตกลง Creator'
      : 'สมัครเป็น Creator';

  const heroSub = pending
    ? 'ใช้เวลาตรวจสอบและอนุมัติ 1–2 วัน'
    : showPolicy
      ? 'อ่านข้อตกลงให้ครบก่อนเริ่มสมัคร'
      : `เผยแพร่ผลงานบน ${PRODUCT_NAME} · รับส่วนแบ่งจาก Gold`;

  function acceptPolicy() {
    markWriterPolicyAccepted(policyVersion);
    setStep('form');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  async function copyProfileUrl() {
    if (!profileUrl) return;
    try {
      await navigator.clipboard.writeText(profileUrl);
      toast.ok('คัดลอก URL โปรไฟล์แล้ว');
    } catch {
      notifyCode('SYS-016');
    }
  }

  return (
    <div className="auth-screen">
      <Topbar
        title={heroTitle}
        back={mePath}
        showCoin={false}
        transparent
        right={<ThemeToggle compact />}
      />
      <div className="pad form-narrow auth-screen-panel writer-register-panel">
        {successOpen && (
          <div className="swal-overlay" role="alertdialog" aria-modal="true" aria-labelledby="writer-apply-ok-title">
            <div className="swal-card swal-card-ok">
              <div className="swal-icon swal-icon-ok" aria-hidden>
                <IconCheck size={36} />
              </div>
              <h2 id="writer-apply-ok-title">ส่งใบสมัครสำเร็จ</h2>
              <p>ใช้เวลาตรวจสอบและอนุมัติ 1–2 วัน · กำลังพาไปหน้าโปรไฟล์…</p>
            </div>
          </div>
        )}

        <div className="auth-hero">
          <BrandLogo size="xl" />
          <h1 className="auth-hero-title">{heroTitle}</h1>
          <p className="auth-hero-sub">{heroSub}</p>
        </div>

        {(author || done) && !rejected && (
          <section className="writer-register-status">
            <div className="writer-register-status-row">
              <div className="writer-register-status-copy">
                <div className="writer-register-pen-name">{author?.display_name || name || '—'}</div>
                {author?.portfolio_url ? (
                  <p className="writer-register-meta">โซเชียล: {author.portfolio_url}</p>
                ) : null}
                {author?.marketing_code ? (
                  <p className="writer-register-meta">รหัสแนะนำ: {author.marketing_code}</p>
                ) : null}
              </div>
              <Badge kind={statusKind(author?.status || 'pending')}>
                {statusLabel(author?.status || 'pending')}
              </Badge>
            </div>
            <div className="writer-register-actions">
              {pending && !rejected && (
                <Link to={mePath} className="btn btn-ghost btn-block">กลับโปรไฟล์</Link>
              )}
            </div>
          </section>
        )}

        {rejected && (
          <p className="writer-register-reject">
            เหตุผล: {author?.reject_reason || '—'} · อ่านข้อตกลงและสมัครใหม่ด้านล่าง
          </p>
        )}

        {showPolicy && (
          <section className="writer-policy">
            <div className="writer-policy-scroll" ref={policyRef}>
              <div
                className="writer-policy-html"
                dangerouslySetInnerHTML={{ __html: sanitizeRichHtml(policyDoc.body_html) }}
              />
            </div>
            <div className="writer-policy-footer">
              {!scrolledEnd && (
                <p className="writer-policy-hint">เลื่อนอ่านจนสุดก่อน จึงจะกดยอมรับได้</p>
              )}
              <button
                type="button"
                className="btn btn-block auth-cta"
                disabled={!scrolledEnd}
                onClick={acceptPolicy}
              >
                ยอมรับข้อตกลง · ไปหน้าสมัคร
              </button>
            </div>
          </section>
        )}

        {showApplyForm && (
          <section className="writer-register-form">
            <div className="writer-register-form-head">
              <button
                type="button"
                className="icon-btn writer-form-back"
                aria-label="ย้อนกลับ"
                onClick={() => setStep('policy')}
              >
                <IconBack size={20} />
              </button>
              <h2>{rejected ? 'สมัครใหม่' : 'ใบสมัคร Creator'}</h2>
            </div>
            <p className="writer-register-note writer-register-note-block">
              ระบบการลงทะเบียนบนเว็บไซต์ปัจจุบันรองรับเฉพาะนักเขียนที่เป็นบุคคลทั่วไป
              สำหรับนิติบุคคลกรุณาติดต่อแอดมินเพื่อสอบถามข้อมูลเพิ่มเติม
            </p>
            <RealEmailNotice className="mb-3" />
            <form onSubmit={(e) => { void onSubmit(e); }}>
              <div className="field">
                <label htmlFor="pen-name">นามปากกา</label>
                <input
                  id="pen-name"
                  required
                  maxLength={80}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="เช่น ฝนโปรย"
                />
                <p className="field-note">ควรสอดคล้องกับชื่อเพจ/บัญชีโซเชียลตามข้อ 7 · แสดงต่อสาธารณะ ห้ามใช้อีเมล · เปลี่ยนภายหลังได้ที่หน้าโปรไฟล์</p>
              </div>

              <div className="field">
                <label htmlFor="marketing-code">
                  รหัสแนะนำ <span className="req">*</span>
                </label>
                <input
                  id="marketing-code"
                  required
                  maxLength={40}
                  value={marketingCode}
                  onChange={(e) => setMarketingCode(e.target.value)}
                  placeholder="000"
                  autoComplete="off"
                />
                <p className="field-note writer-deal-note">
                  ใส่รหัสจากทีมขาย (ถ้ามี) เพื่อกำหนด<strong>ระดับเริ่มต้น</strong>และ<strong>จำนวนเดือนที่ล็อกระดับ</strong>
                  · หากไม่มีรหัส ให้ใส่ <strong>000</strong>
                </p>
              </div>

              <div className="writer-profile-backlink">
                <div className="writer-profile-backlink-label">URL โปรไฟล์ {PRODUCT_NAME} ของคุณ</div>
                <div className="writer-profile-backlink-row">
                  <code>{profileUrl || '—'}</code>
                  <button type="button" className="btn btn-ghost btn-sm" disabled={!profileUrl} onClick={() => { void copyProfileUrl(); }}>
                    คัดลอก
                  </button>
                </div>
                <p className="field-note">
                  นำไปวางในช่องแนะนำตัวบนโซเชียล (เช่น Intro / Bio) ตามข้อ 7 แล้วคัดลอกลิงก์เพจหรือบัญชีมาวางด้านล่าง
                </p>
              </div>

              <div className="field">
                <label htmlFor="portfolio-url">ลิงก์โซเชียล (Facebook / X ฯลฯ)</label>
                <input
                  id="portfolio-url"
                  type="url"
                  required
                  maxLength={500}
                  value={portfolioUrl}
                  onChange={(e) => setPortfolioUrl(e.target.value)}
                  placeholder="https://www.facebook.com/... หรือ https://x.com/..."
                />
                <p className="field-note">
                  ใช้เพจหรือบัญชีที่ติดต่อได้ (Facebook, X ฯลฯ) และต้องมีลิงก์กลับไปยังโปรไฟล์บน {PRODUCT_NAME} แล้ว
                </p>
              </div>

              <p className="writer-register-note writer-register-note-block">
                ใช้เวลาตรวจสอบและอนุมัติ 1–2 วัน
              </p>

              <button type="submit" className="btn btn-block auth-cta" disabled={!canSubmit}>
                {busy ? (
                  'กำลังส่ง…'
                ) : (
                  <>
                    <IconUserPlus size={20} className="auth-cta-ic" />
                    <span>{rejected ? 'ส่งใบสมัครใหม่' : 'ส่งใบสมัคร'}</span>
                  </>
                )}
              </button>
            </form>
          </section>
        )}
      </div>
    </div>
  );
}
