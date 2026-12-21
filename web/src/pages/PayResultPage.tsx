import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Topbar } from '../components/Topbar';
import { BrandMascot } from '../components/BrandAssets';
import { CoinAmount } from '../components/CoinAmount';
import { PageLoading } from '../components/PageLoading';
import { IconCheck, IconX } from '../components/icons';
import { useSiteContactLinks } from '../lib/useSiteContactLinks';
import {
  getTopupPaymentStatusByCharge,
} from '../lib/topupPayment';
import { describePaymentFailure, ERRORS, mapPaymentFailure, type ErrorCode } from '../lib/errors';

type ViewState =
  | { kind: 'loading' }
  | { kind: 'checking' }
  | { kind: 'submitted'; reference: string }
  | { kind: 'success'; coins: number; balance: number }
  | { kind: 'fail'; message: string }
  | { kind: 'pending' };

export function PayResultPage() {
  const { status } = useParams<{ status: string }>();
  const nav = useNavigate();
  const [search] = useSearchParams();
  const contactLinks = useSiteContactLinks();
  const lineSupportUrl = contactLinks?.line.trim() ?? '';
  const loc = useLocation() as {
    state?: { coins?: number; balance?: number; message?: string; failure_code?: string; code?: string; slipSubmitted?: boolean };
  };
  const routeStatus = status === 'success' || status === 'fail' || status === 'pending' || status === 'submitted' ? status : 'pending';
  const charge = String(search.get('charge') || '').trim();

  const [view, setView] = useState<ViewState>({ kind: 'loading' });

  useEffect(() => {
    let cancelled = false;
    let pollTimer: number | undefined;

    async function run() {
      // Fail page: map payment failure codes; charge optional
      if (routeStatus === 'fail') {
        const fromState = loc.state?.code;
        const code: ErrorCode = fromState && fromState in ERRORS ? (fromState as ErrorCode) : mapPaymentFailure(loc.state?.failure_code || '');
        const message = `${ERRORS[code].th} (${code})`;
        if (!cancelled) setView({ kind: 'fail', message });
        return;
      }

      if (routeStatus === 'submitted') {
        if (!loc.state?.slipSubmitted) {
          nav('/wallet/topup', { replace: true });
          return;
        }
        setView({ kind: 'submitted', reference: charge });
        if (!charge || charge.length < 8) return;
        const started = Date.now();
        const checkPayment = async () => {
          try {
            const st = await getTopupPaymentStatusByCharge(charge);
            if (cancelled) return;
            if (st.status === 'successful' && st.owned !== false) {
              const coins = Number(st.coins || 0) + Number(st.bonus_coins || 0);
              setView({ kind: 'success', coins, balance: Number(st.balance || 0) });
              return;
            }
            if (Date.now() - started < 15 * 60 * 1000 && st.status !== 'failed' && st.status !== 'expired') {
              pollTimer = window.setTimeout(() => { void checkPayment(); }, 4000);
            }
          } catch {
            if (!cancelled && Date.now() - started < 15 * 60 * 1000) {
              pollTimer = window.setTimeout(() => { void checkPayment(); }, 4000);
            }
          }
        };
        void checkPayment();
        return;
      }

      // Pending route (mock flow) — neutral wait
      if (routeStatus === 'pending' && !charge) {
        if (!cancelled) setView({ kind: 'pending' });
        return;
      }

      // Success (and pending+charge): must verify ownership via API
      if (!charge || charge.length < 8) {
        if (!cancelled) {
          // Direct open of /wallet/pay/success without charge → no spoofed success
          setView({ kind: 'checking' });
          window.setTimeout(() => {
            if (!cancelled) nav('/wallet', { replace: true });
          }, 1600);
        }
        return;
      }

      try {
        const st = await getTopupPaymentStatusByCharge(charge);
        if (cancelled) return;
        if (st.status === 'successful' && st.owned !== false) {
          const coins = Number(st.coins || 0) + Number(st.bonus_coins || 0);
          setView({
            kind: 'success',
            coins: coins > 0 ? coins : Number(loc.state?.coins || 0),
            balance: Number(st.balance || loc.state?.balance || 0),
          });
          return;
        }
        if (st.status === 'failed' || st.status === 'expired') {
          setView({
            kind: 'fail',
            message: describePaymentFailure(st.status),
          });
          return;
        }
        // pending / checking / not owned
        setView({ kind: 'checking' });
      } catch {
        if (!cancelled) setView({ kind: 'checking' });
      }
    }

    void run();
    return () => {
      cancelled = true;
      if (pollTimer !== undefined) window.clearTimeout(pollTimer);
    };
  }, [routeStatus, charge, loc.state, nav]);

  if (view.kind === 'loading') {
    return <PageLoading variant="full" label="กำลังตรวจสอบการชำระ…" />;
  }

  const title =
    view.kind === 'success'
      ? 'ชำระสำเร็จ'
      : view.kind === 'fail'
        ? 'ชำระไม่สำเร็จ'
        : view.kind === 'checking'
          ? 'กำลังตรวจสอบ'
        : view.kind === 'submitted'
          ? 'ส่งสลิปเรียบร้อย'
          : 'รอการยืนยัน';
  const color =
    view.kind === 'success'
      ? 'var(--ok)'
      : view.kind === 'fail'
        ? 'var(--danger)'
        : 'var(--primary)';

  return (
    <>
      <Topbar title={title} back="/wallet/topup" showCoin={false} />
      <div className="pad form-narrow">
        <div className="card center mt-3" style={{ padding: 28 }}>
          {view.kind === 'success' ? (
            <BrandMascot size="md" className="pay-mascot" />
          ) : (
            <div className="pay-status-ic" style={{ color, marginBottom: 8 }}>
              {view.kind === 'fail' ? <IconX size={48} /> : <IconCheck size={48} />}
            </div>
          )}
          <h1 style={{ fontSize: 22, color, marginBottom: 8 }}>{title}</h1>
          {view.kind === 'success' && (
            <p className="muted mt-3" style={{ lineHeight: 1.6 }}>
              ได้รับ <strong style={{ color: 'var(--text)' }}><CoinAmount value={view.coins || '—'} /></strong> เหรียญ
              <br />
              ยอดคงเหลือ <strong style={{ color: 'var(--text)' }}>{view.balance || '—'}</strong>
            </p>
          )}
          {view.kind === 'checking' && (
            <p className="muted mt-3">กำลังตรวจสอบสถานะการชำระกับระบบ…</p>
          )}
          {view.kind === 'submitted' && (
            <p className="muted mt-3" style={{ lineHeight: 1.7 }}>
              ได้รับสลิปเรียบร้อยแล้ว ระบบกำลังตรวจสอบการชำระเงิน
              <br />
              เมื่อยืนยันยอดแล้ว ระบบจะเติม Gold ให้อัตโนมัติ
              <br />
              หาก Gold ไม่เข้า กรุณาติดต่อเจ้าหน้าที่พร้อมแจ้งรหัสอ้างอิง {view.reference}
            </p>
          )}
          {view.kind === 'pending' && (
            <p className="muted mt-3">รอการยืนยันการชำระ กรุณารอสักครู่</p>
          )}
          {view.kind === 'fail' && (
            <p className="muted mt-3">{view.message}</p>
          )}
          <p className="ex mt-3">เหรียญคืนไม่ได้</p>
        </div>
        <div className="stack mt-4">
          {view.kind === 'success' && (
            <>
              <Link to="/wallet" className="btn btn-primary btn-block">ดูกระเป๋า</Link>
              <Link to="/" className="btn btn-ghost btn-block">กลับหน้าแรก</Link>
            </>
          )}
          {view.kind === 'fail' && (
            <>
              <Link to="/wallet/topup" className="btn btn-coin btn-block">ลองใหม่</Link>
              <Link to="/wallet" className="btn btn-ghost btn-block">กระเป๋า</Link>
            </>
          )}
          {(view.kind === 'pending' || view.kind === 'checking') && (
            <Link to="/wallet" className="btn btn-ghost btn-block">ไปกระเป๋า</Link>
          )}
          {view.kind === 'submitted' && (
            <>
              {lineSupportUrl ? (
                <a href={lineSupportUrl} target="_blank" rel="noopener noreferrer" className="btn btn-primary btn-block">
                  แชทกับเจ้าหน้าที่ทาง LINE
                </a>
              ) : (
                <Link to={`/help/report?topic=topup&reference=${encodeURIComponent(view.reference)}`} className="btn btn-primary btn-block">
                  ติดต่อเจ้าหน้าที่
                </Link>
              )}
              <Link to="/wallet" className="btn btn-ghost btn-block">กลับไปกระเป๋า</Link>
            </>
          )}
        </div>
      </div>
    </>
  );
}

