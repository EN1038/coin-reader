import { Link } from 'react-router-dom';
import { BrandMascot } from '../components/BrandAssets';

/** Unknown URL. The server already answers 404 (Vercel 404.html); RouteSeo marks it noindex. */
export function NotFoundPage() {
  return (
    <div className="cm-empty" style={{ padding: '48px 16px', textAlign: 'center' }}>
      <BrandMascot size="sm" />
      <h1 style={{ fontSize: 20, margin: '12px 0 6px' }}>ไม่พบหน้านี้</h1>
      <p className="muted" style={{ margin: '0 0 16px' }}>ลิงก์อาจไม่ถูกต้อง หรือหน้านี้ถูกย้ายไปแล้ว</p>
      <div style={{ display: 'flex', gap: 8, justifyContent: 'center', flexWrap: 'wrap' }}>
        <Link to="/" className="btn btn-primary">กลับหน้าแรก</Link>
        <Link to="/discover" className="btn btn-ghost">ค้นหาเรื่อง</Link>
      </div>
    </div>
  );
}
