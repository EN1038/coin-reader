import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Topbar } from '../../components/Topbar';
import { toast } from '../../components/Toast';
import { errMessage, useApp } from '../../context/AppContext';
import { api } from '../../lib/supabase';

export function ReadingWrappedPage() {
  const { user } = useApp();
  const year = new Date().toLocaleString('en-CA', { timeZone: 'Asia/Bangkok', year: 'numeric' });
  const month = Number(new Date().toLocaleString('en-CA', { timeZone: 'Asia/Bangkok', month: 'numeric' }));
  const [monthly, setMonthly] = useState<Record<string, unknown> | null>(null);
  const [yearly, setYearly] = useState<Record<string, unknown> | null>(null);
  const [page, setPage] = useState(0);

  useEffect(() => {
    if (!user) return;
    (async () => {
      try {
        if (api.collectionBuildMonthlySummary) {
          setMonthly(await api.collectionBuildMonthlySummary(Number(year), month));
        }
        if (api.collectionBuildYearlyWrapped) {
          setYearly(await api.collectionBuildYearlyWrapped(Number(year)));
        }
      } catch (err) {
        toast.error(errMessage(err));
      }
    })();
  }, [user?.id, year, month]);

  if (!user) {
    return (
      <>
        <Topbar title="Reading Wrapped" back="/me" showCoin={false} />
        <div className="pad form-narrow">
          <Link to="/auth/login?next=/me/wrapped" className="btn btn-primary">เข้าสู่ระบบ</Link>
        </div>
      </>
    );
  }

  const pages = (Array.isArray(yearly?.pages) ? yearly!.pages : [
    { title: 'Your Reading Year', body: yearly },
    { title: 'This Month', body: monthly },
  ]) as Array<Record<string, unknown>>;
  const current = pages[Math.min(page, Math.max(pages.length - 1, 0))] || {};

  return (
    <>
      <Topbar title="Reading Wrapped" back="/me/identity" showCoin={false} />
      <div className="pad collection-page">
        <div className="card pad muted">
          ใช้ข้อมูลจริงจาก Qualified Reading / Period Snapshot (Asia/Bangkok) · ไม่แสดงตัวเลขสมมติ · ไม่เปิดเผยประวัติอ่อนไหวโดยอัตโนมัติ
        </div>
        <div className="card pad" style={{ minHeight: 240 }}>
          <h2>{String(current.title || current.heading || `หน้า ${page + 1}`)}</h2>
          <pre style={{ whiteSpace: 'pre-wrap', fontSize: 12 }}>
            {JSON.stringify(current.body || current, null, 2)}
          </pre>
        </div>
        <div className="collection-actions" style={{ display: 'flex', gap: 8 }}>
          <button type="button" className="btn btn-ghost" disabled={page <= 0} onClick={() => setPage((p) => p - 1)}>ก่อนหน้า</button>
          <button type="button" className="btn btn-primary" disabled={page >= pages.length - 1} onClick={() => setPage((p) => p + 1)}>ถัดไป</button>
        </div>
      </div>
    </>
  );
}
