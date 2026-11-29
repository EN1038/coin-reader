import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Topbar } from '../../components/Topbar';
import { toast } from '../../components/Toast';
import { errMessage } from '../../context/AppContext';
import { api } from '../../lib/supabase';

export function WriterCollectionStatsPage() {
  const [stats, setStats] = useState<Record<string, unknown> | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const loadStats = api.collectionCreatorStats;
    if (!loadStats) {
      setLoading(false);
      return;
    }
    void (async () => {
      setLoading(true);
      try {
        setStats(await loadStats(null));
      } catch (err) {
        toast.error(errMessage(err));
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  const creatorCats = (stats?.creator_categories as Array<Record<string, unknown>> | undefined) ?? [];
  const fanCats = (stats?.fan_favorite_categories as Array<Record<string, unknown>> | undefined) ?? [];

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
          <>
            <div className="admin-grid-2">
              <div className="card pad"><strong>ผลงานทั้งหมด</strong><div style={{ fontSize: 28 }}>{Number(stats.works_total ?? stats.works_count ?? 0)}</div></div>
              <div className="card pad"><strong>ผลงานที่เผยแพร่</strong><div style={{ fontSize: 28 }}>{Number(stats.works_published ?? 0)}</div></div>
              <div className="card pad"><strong>ตอนที่เผยแพร่</strong><div style={{ fontSize: 28 }}>{Number(stats.published_chapters ?? 0)}</div></div>
              <div className="card pad"><strong>เรื่องจบ</strong><div style={{ fontSize: 28 }}>{Number(stats.completed_works ?? 0)}</div></div>
              <div className="card pad"><strong>ผู้อ่านไม่ซ้ำ</strong><div style={{ fontSize: 28 }}>{Number(stats.unique_readers ?? 0)}</div></div>
              <div className="card pad"><strong>ผู้ติดตาม</strong><div style={{ fontSize: 28 }}>{Number(stats.followers ?? 0)}</div></div>
              <div className="card pad"><strong>ผู้สนับสนุน</strong><div style={{ fontSize: 28 }}>{Number(stats.supporters ?? 0)}</div></div>
              <div className="card pad"><strong>ผู้สนับสนุนซ้ำ</strong><div style={{ fontSize: 28 }}>{Number(stats.repeat_supporters ?? 0)}</div></div>
              <div className="card pad"><strong>Manga</strong><div style={{ fontSize: 28 }}>{Number(stats.manga_works ?? 0)}</div></div>
              <div className="card pad"><strong>Novel</strong><div style={{ fontSize: 28 }}>{Number(stats.novel_works ?? 0)}</div></div>
              <div className="card pad"><strong>Translation</strong><div style={{ fontSize: 28 }}>{Number(stats.translation_works ?? 0)}</div></div>
              <div className="card pad"><strong>Original / Canvas</strong><div style={{ fontSize: 28 }}>{Number(stats.original_canvas_works ?? 0)}</div></div>
              <div className="card pad"><strong>ความสำเร็จ</strong><div style={{ fontSize: 28 }}>{Number(stats.achievements_unlocked ?? 0)}</div></div>
            </div>

            <div className="card pad">
              <strong>หมวดหมู่ที่คุณเผยแพร่บ่อย</strong>
              {creatorCats.length === 0 ? (
                <p className="muted">ยังไม่มีข้อมูล</p>
              ) : (
                <ul>
                  {creatorCats.map((row) => (
                    <li key={String(row.category)}>
                      {String(row.category)} — {Number(row.works)} เรื่อง ({Number(row.percent)}%)
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="card pad">
              <strong>หมวดหมู่ที่แฟนคลับนิยมอ่านจากผลงานของคุณ</strong>
              <p className="muted">จาก Qualified Reading ของผู้อ่าน — แยกจากหมวดที่คุณเผยแพร่</p>
              {fanCats.length === 0 ? (
                <p className="muted">ยังไม่มีข้อมูลเพียงพอ</p>
              ) : (
                <ul>
                  {fanCats.map((row) => (
                    <li key={String(row.slug)}>
                      {String(row.slug)} — {Number(row.unique_chapters)} ตอน ({Number(row.percent)}%)
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="collection-actions">
              <Link to="/me/achievements" className="btn btn-ghost">ความสำเร็จของฉัน</Link>
              <Link to="/me/collection" className="btn btn-ghost">คลังของสะสม</Link>
            </div>
          </>
        )}
      </div>
    </>
  );
}
