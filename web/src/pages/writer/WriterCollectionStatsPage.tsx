import { useEffect, useState } from 'react';
import { Topbar } from '../../components/Topbar';
import { toast } from '../../components/Toast';
import { errMessage } from '../../context/AppContext';
import { api } from '../../lib/supabase';

export function WriterCollectionStatsPage() {
  const [stats, setStats] = useState<Record<string, unknown> | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!api.collectionCreatorStats) {
      setLoading(false);
      return;
    }
    void (async () => {
      setLoading(true);
      try {
        setStats(await api.collectionCreatorStats(null));
      } catch (err) {
        toast.error(errMessage(err));
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  return (
    <>
      <Topbar title="สถิติ Creator" back="/writer" showCoin={false} />
      <div className="pad collection-page">
        <div className="card pad muted">
          แสดงเฉพาะสถิติของตนเอง — ไม่เปิดเผยประวัติการอ่านรายบุคคลของนักอ่าน
        </div>
        {loading ? (
          <div className="card pad muted">กำลังโหลด...</div>
        ) : !stats ? (
          <div className="card pad">ไม่พบข้อมูลนักสร้าง</div>
        ) : (
          <div className="admin-grid-2">
            <div className="card pad"><strong>ผลงาน</strong><div style={{ fontSize: 28 }}>{Number(stats.works_count ?? 0)}</div></div>
            <div className="card pad"><strong>ตอนที่เผยแพร่</strong><div style={{ fontSize: 28 }}>{Number(stats.published_chapters ?? 0)}</div></div>
            <div className="card pad"><strong>เรื่องจบ</strong><div style={{ fontSize: 28 }}>{Number(stats.completed_works ?? 0)}</div></div>
            <div className="card pad"><strong>ผู้อ่านไม่ซ้ำ</strong><div style={{ fontSize: 28 }}>{Number(stats.unique_readers ?? 0)}</div></div>
            <div className="card pad"><strong>ผู้ติดตาม (bookshelf)</strong><div style={{ fontSize: 28 }}>{Number(stats.followers ?? 0)}</div></div>
            <div className="card pad"><strong>สัดส่วน Translation</strong><div style={{ fontSize: 28 }}>{Number(stats.translation_share ?? 0)}%</div></div>
            <div className="card pad"><strong>สัดส่วน Canvas/Original</strong><div style={{ fontSize: 28 }}>{Number(stats.canvas_share ?? 0)}%</div></div>
          </div>
        )}
      </div>
    </>
  );
}
