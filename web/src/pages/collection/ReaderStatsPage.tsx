import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Topbar } from '../../components/Topbar';
import { Select } from '../../components/Select';
import { Switch } from '../../components/Switch';
import { toast } from '../../components/Toast';
import { useApp } from '../../context/AppContext';
import { api } from '../../lib/supabase';
import { notifyError } from '../../lib/errors';

const PERIOD_OPTIONS = [
  { value: 'this_month', label: 'เดือนนี้' },
  { value: 'last_month', label: 'เดือนที่ผ่านมา' },
  { value: 'this_year', label: 'ปีนี้' },
  { value: 'last_year', label: 'ปีที่ผ่านมา' },
  { value: 'all', label: 'ตลอดระยะเวลาการใช้งาน' },
];

export function ReaderStatsPage() {
  const { user } = useApp();
  const [stats, setStats] = useState<Record<string, unknown> | null>(null);
  const [loading, setLoading] = useState(true);
  const [period, setPeriod] = useState('this_month');
  const [statsPublic, setStatsPublic] = useState(false);
  const [affinityPublic, setAffinityPublic] = useState(false);

  async function load(nextPeriod = period) {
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
      setStats(await api.collectionReaderStats(undefined, nextPeriod));
    } catch (err) {
      notifyError(err);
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
      notifyError(err);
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
  const affinity = (stats?.affinity as Array<Record<string, unknown>> | undefined) ?? [];
  const topAuthors = (stats?.top_authors as Array<Record<string, unknown>> | undefined) ?? [];

  return (
    <>
      <Topbar title="สถิตินักอ่าน" back="/me" showCoin={false} />
      <div className="pad collection-page">
        <div className="card pad">
          <p className="muted" style={{ marginTop: 0 }}>
            นับจาก Qualified Reading จริงเท่านั้น (Asia/Bangkok) — ไม่ใช้ยอด View
          </p>
          <label className="field">
            <span>ช่วงเวลา</span>
            <Select
              value={period}
              onChange={(v) => {
                const next = String(v ?? 'all');
                setPeriod(next);
                void load(next);
              }}
              options={PERIOD_OPTIONS}
              aria-label="ช่วงเวลาสถิติ"
            />
          </label>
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
              <strong>Lifetime Unique Chapters</strong>
              <div style={{ fontSize: 28, marginTop: 8 }}>{Number(stats?.lifetime_unique_chapters ?? 0)}</div>
            </div>
            <div className="card pad">
              <strong>ตอนไม่ซ้ำในช่วงที่เลือก</strong>
              <div style={{ fontSize: 28, marginTop: 8 }}>{Number(stats?.period_unique_chapters ?? stats?.unique_chapters ?? 0)}</div>
            </div>
            <div className="card pad">
              <strong>Year Unique Chapters</strong>
              <div style={{ fontSize: 28, marginTop: 8 }}>{Number(stats?.year_unique_chapters ?? 0)}</div>
            </div>
            <div className="card pad">
              <strong>อ่านซ้ำในช่วง (Reread Events)</strong>
              <div style={{ fontSize: 28, marginTop: 8 }}>{Number(stats?.period_reread_events ?? 0)}</div>
              <p className="muted" style={{ marginBottom: 0, fontSize: 12 }}>แยกจาก Unique — นับจาก read_count ของ period</p>
            </div>
            <div className="card pad">
              <strong>เรื่องที่อ่าน</strong>
              <div style={{ fontSize: 28, marginTop: 8 }}>{Number(stats?.unique_works ?? 0)}</div>
            </div>
            <div className="card pad">
              <strong>เรื่องที่อ่านจบ</strong>
              <div style={{ fontSize: 28, marginTop: 8 }}>{Number(stats?.completed_works ?? 0)}</div>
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
            <div className="card pad">
              <strong>ผู้สร้างที่อ่าน</strong>
              <div style={{ fontSize: 28, marginTop: 8 }}>{Number(stats?.creators_read ?? 0)}</div>
            </div>
            <div className="card pad">
              <strong>เรื่องที่ติดตาม</strong>
              <div style={{ fontSize: 28, marginTop: 8 }}>{Number(stats?.followed_works ?? 0)}</div>
            </div>
            <div className="card pad">
              <strong>ความสำเร็จ</strong>
              <div style={{ fontSize: 28, marginTop: 8 }}>{Number(stats?.achievements_unlocked ?? 0)}</div>
            </div>
            <div className="card pad">
              <strong>ของสะสม</strong>
              <div style={{ fontSize: 28, marginTop: 8 }}>{Number(stats?.collection_owned ?? 0)}</div>
            </div>
          </div>
        )}

        <div className="card pad">
          <strong>Category Affinity (1/N)</strong>
          {affinity.length === 0 ? (
            <p className="muted">ยังไม่มีข้อมูลเพียงพอ</p>
          ) : (
            <ul>
              {affinity.map((row) => (
                <li key={String(row.slug)}>{String(row.slug)} — {Number(row.percent).toFixed(1)}%</li>
              ))}
            </ul>
          )}
        </div>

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
          <strong>ผู้สร้างที่อ่านบ่อย</strong>
          {topAuthors.length === 0 ? (
            <p className="muted">ยังไม่มีข้อมูล</p>
          ) : (
            <ul>
              {topAuthors.map((row) => (
                <li key={String(row.author_id)}>{String(row.author_id).slice(0, 8)}… — {Number(row.chapters)} ตอน</li>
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
