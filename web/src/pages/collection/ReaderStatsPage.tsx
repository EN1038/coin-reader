import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Topbar } from '../../components/Topbar';
import { Switch } from '../../components/Switch';
import { toast } from '../../components/Toast';
import { errMessage, useApp } from '../../context/AppContext';
import { api } from '../../lib/supabase';

export function ReaderStatsPage() {
  const { user } = useApp();
  const [stats, setStats] = useState<Record<string, unknown> | null>(null);
  const [loading, setLoading] = useState(true);
  const [statsPublic, setStatsPublic] = useState(false);
  const [affinityPublic, setAffinityPublic] = useState(false);

  async function load() {
    if (!api.collectionReaderStats) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const now = new Date();
      if (api.collectionRecomputeAffinity) {
        try {
          await api.collectionRecomputeAffinity(now.getFullYear(), now.getMonth() + 1);
        } catch {
          /* affinity recompute is best-effort */
        }
      }
      setStats(await api.collectionReaderStats());
    } catch (err) {
      toast.error(errMessage(err));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  async function savePrivacy() {
    if (!api.collectionUpsertPrivacySettings) return;
    try {
      await api.collectionUpsertPrivacySettings({
        stats_public: statsPublic,
        affinity_public: affinityPublic,
      });
      toast.ok('บันทึกความเป็นส่วนตัวแล้ว');
    } catch (err) {
      toast.error(errMessage(err));
    }
  }

  if (!user) {
    return (
      <>
        <Topbar title="สถิตินักอ่าน" back="/" showCoin={false} />
        <div className="pad form-narrow">
          <div className="card center">
            <p className="mb-3">เข้าสู่ระบบก่อนเพื่อดูสถิติการอ่าน</p>
            <Link to="/auth/login?next=/me/stats" className="btn btn-primary btn-block">เข้าสู่ระบบ</Link>
          </div>
        </div>
      </>
    );
  }

  const topCategories = (stats?.top_categories as Array<Record<string, unknown>> | undefined) ?? [];
  const topTags = (stats?.top_tags as Array<Record<string, unknown>> | undefined) ?? [];

  return (
    <>
      <Topbar title="สถิตินักอ่าน" back="/me" showCoin={false} />
      <div className="pad collection-page">
        <div className="card pad">
          <p className="muted" style={{ marginTop: 0 }}>
            นับจากข้อมูล Qualified Reading จริงเท่านั้น ไม่ใช้ยอด View
          </p>
          <div className="collection-actions" style={{ marginTop: 12 }}>
            <Link to="/me/achievements" className="btn btn-ghost">ความสำเร็จ</Link>
            <Link to="/me/collection/discover" className="btn btn-ghost">Discover</Link>
          </div>
        </div>

        {loading ? (
          <div className="card pad muted">กำลังโหลดสถิติ...</div>
        ) : (
          <div className="admin-grid-2">
            <div className="card pad">
              <strong>ตอนที่อ่านแบบไม่ซ้ำ</strong>
              <div style={{ fontSize: 28, marginTop: 8 }}>{Number(stats?.unique_chapters ?? 0)}</div>
            </div>
            <div className="card pad">
              <strong>เรื่องที่อ่าน</strong>
              <div style={{ fontSize: 28, marginTop: 8 }}>{Number(stats?.unique_works ?? 0)}</div>
            </div>
            <div className="card pad">
              <strong>Manga</strong>
              <div style={{ fontSize: 28, marginTop: 8 }}>{Number(stats?.manga_chapters ?? 0)}</div>
            </div>
            <div className="card pad">
              <strong>Novel</strong>
              <div style={{ fontSize: 28, marginTop: 8 }}>{Number(stats?.novel_chapters ?? 0)}</div>
            </div>
            <div className="card pad">
              <strong>Translation</strong>
              <div style={{ fontSize: 28, marginTop: 8 }}>{Number(stats?.translation_works ?? 0)}</div>
            </div>
            <div className="card pad">
              <strong>Original / Canvas</strong>
              <div style={{ fontSize: 28, marginTop: 8 }}>{Number(stats?.original_canvas_works ?? 0)}</div>
            </div>
          </div>
        )}

        <div className="card pad">
          <strong>หมวดหมู่ที่สนใจ (Genre counts — ไม่ใช่ Affinity %)</strong>
          {topCategories.length === 0 ? (
            <p className="muted">ยังไม่มีข้อมูลเพียงพอ</p>
          ) : (
            <ul>
              {topCategories.map((row) => (
                <li key={String(row.slug)}>{String(row.slug)} — {Number(row.unique_chapters)} ตอน</li>
              ))}
            </ul>
          )}
        </div>

        <div className="card pad">
          <strong>แท็กที่สนใจ</strong>
          {topTags.length === 0 ? (
            <p className="muted">ยังไม่มีข้อมูล</p>
          ) : (
            <ul>
              {topTags.map((row) => (
                <li key={String(row.tag)}>{String(row.tag)} — {Number(row.count)}</li>
              ))}
            </ul>
          )}
        </div>

        <div className="card pad">
          <strong>ความเป็นส่วนตัว</strong>
          <p className="muted">ค่าเริ่มต้นเป็น Private</p>
          <label className="field collection-switch-row">
            <span>เปิดเผยสถิติ</span>
            <Switch checked={statsPublic} onChange={setStatsPublic} aria-label="เปิดเผยสถิติ" />
          </label>
          <label className="field collection-switch-row">
            <span>เปิดเผย Category Affinity</span>
            <Switch checked={affinityPublic} onChange={setAffinityPublic} aria-label="เปิดเผย affinity" />
          </label>
          <button type="button" className="btn btn-primary" onClick={() => void savePrivacy()}>บันทึก</button>
        </div>
      </div>
    </>
  );
}
