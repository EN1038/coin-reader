import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Topbar } from '../../components/Topbar';
import { IconTrophy } from '../../components/icons';
import { toast } from '../../components/Toast';
import { errMessage, useApp } from '../../context/AppContext';
import { api } from '../../lib/supabase';

export function MyAchievementsPage() {
  const { user } = useApp();
  const [rows, setRows] = useState<Array<Record<string, unknown>>>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const listAchievements = api.collectionListMyAchievements;
    if (!listAchievements) {
      setLoading(false);
      return;
    }
    void (async () => {
      setLoading(true);
      try {
        if (api.collectionDrainMyAchievementJobs) {
          try { await api.collectionDrainMyAchievementJobs(20); } catch { /* best-effort */ }
        }
        setRows(await listAchievements());
      } catch (err) {
        toast.error(errMessage(err));
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  if (!user) {
    return (
      <>
        <Topbar title="ความสำเร็จ" back="/" showCoin={false} />
        <div className="pad form-narrow">
          <div className="card center">
            <p className="mb-3">เข้าสู่ระบบก่อนเพื่อดูความสำเร็จ</p>
            <Link to="/auth/login?next=/me/achievements" className="btn btn-primary btn-block">เข้าสู่ระบบ</Link>
          </div>
        </div>
      </>
    );
  }

  return (
    <>
      <Topbar title="ความสำเร็จ" back="/me" showCoin={false} />
      <div className="pad collection-page">
        <div className="card pad muted">
          ความสำเร็จถาวร ไม่มีการแข่งขัน ไม่มี XP / Level / Daily Mission
        </div>
        {loading ? (
          <div className="card pad muted">กำลังโหลด...</div>
        ) : rows.length === 0 ? (
          <div className="card pad center">
            <IconTrophy size={28} />
            <p>ยังไม่มีความสำเร็จที่แสดงได้</p>
            <Link to="/me/stats" className="btn btn-ghost">ดูสถิติการอ่าน</Link>
          </div>
        ) : (
          <div className="collection-grid">
            {rows.map((row) => {
              const unlocked = Boolean(row.unlocked);
              const current = Number(row.current_count ?? 0);
              const target = Number(row.progress_target ?? row.target_count ?? 0);
              return (
                <article key={String(row.id)} className={`collection-card${unlocked ? ' is-equipped' : ''}`}>
                  <div className="collection-card-body">
                    <div className="collection-card-head">
                      <strong>{String(row.title)}</strong>
                      <span className="collection-rarity">{unlocked ? 'ปลดล็อกแล้ว' : 'กำลังดำเนินการ'}</span>
                    </div>
                    <div className="muted" style={{ fontSize: 13 }}>{String(row.description || '')}</div>
                    <div className="collection-meta-row">
                      <span>{String(row.rule_kind)}</span>
                      {target > 0 ? <span>{current}/{target}</span> : null}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>
    </>
  );
}
