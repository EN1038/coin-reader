import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useOutletContext } from 'react-router-dom';
import { Badge } from '../../components/Badge';
import { Select } from '../../components/Select';
import { Topbar } from '../../components/Topbar';
import { toast } from '../../components/Toast';
import { IconCalendar, IconInfo, IconRefresh } from '../../components/icons';
import { errMessage } from '../../context/AppContext';
import { api } from '../../lib/supabase';
import type { AuthorRecord } from '../../lib/types';
import { requireApprovedAuthor } from './WriterLayout';

type Rec = Record<string, unknown>;

const TOTAL_LABELS: Array<{ key: string; label: string }> = [
  { key: 'works_published', label: 'ผลงานที่เผยแพร่ในปีนี้' },
  { key: 'chapters_published', label: 'ตอนที่เผยแพร่ในปีนี้' },
  { key: 'new_followers', label: 'ผู้ติดตามใหม่' },
  { key: 'bookshelf_adds', label: 'เพิ่มเข้าชั้นหนังสือ' },
  { key: 'unique_readers', label: 'ผู้อ่านไม่ซ้ำ' },
  { key: 'unique_chapters_read', label: 'ตอนที่ถูกอ่าน (ไม่ซ้ำ)' },
  { key: 'read_events', label: 'จำนวนครั้งที่อ่าน' },
];

const MONTHS_TH = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];

function rec(v: unknown): Rec {
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as Rec) : {};
}
function list(v: unknown): Rec[] {
  return Array.isArray(v) ? (v as unknown[]).map(rec) : [];
}
function n(v: unknown): string {
  return (Number(v) || 0).toLocaleString('th-TH');
}

function bangkokYear(): number {
  return Number(new Date().toLocaleString('en-CA', { timeZone: 'Asia/Bangkok', year: 'numeric' }));
}

/**
 * Creator Yearly Summary — collection_build_creator_yearly_summary(p_author := null, p_year).
 * The RPC also returns a PRIVATE `financial` block; this page deliberately never reads or renders it.
 */
export function WriterYearlySummaryPage() {
  const { author } = useOutletContext<{ author?: AuthorRecord }>();
  const gate = requireApprovedAuthor(author);
  const thisYear = bangkokYear();
  const [year, setYear] = useState(String(thisYear));
  const [data, setData] = useState<Rec | null>(null);
  const [loading, setLoading] = useState(true);
  const [unavailable, setUnavailable] = useState<string | null>(null);

  const yearOptions = useMemo(
    () => Array.from({ length: 5 }, (_, i) => {
      const y = thisYear - i;
      return { value: String(y), label: `${y} (พ.ศ. ${y + 543})` };
    }),
    [thisYear],
  );

  const load = useCallback(async () => {
    if (!api.collectionBuildCreatorYearlySummary) {
      setUnavailable('ระบบยังไม่รองรับสรุปรายปีในโหมดนี้');
      setLoading(false);
      return;
    }
    setLoading(true);
    setUnavailable(null);
    try {
      setData(await api.collectionBuildCreatorYearlySummary(Number(year), null));
    } catch (err) {
      setData(null);
      const msg = errMessage(err);
      if (/FEATURE_DISABLED/i.test(msg)) setUnavailable('ฟีเจอร์สรุปรายปียังไม่เปิดใช้งาน');
      else if (/AUTHOR_NOT_FOUND/i.test(msg)) setUnavailable('ไม่พบข้อมูล Creator ของบัญชีนี้');
      else {
        setUnavailable('โหลดสรุปไม่สำเร็จ');
        toast.error(msg);
      }
    } finally {
      setLoading(false);
    }
  }, [year]);

  useEffect(() => {
    if (!gate) void load();
  }, [gate, load]);

  if (gate) return <>{gate}</>;

  const period = rec(data?.period);
  const totals = rec(data?.totals);
  const hasData = data?.has_data === true;
  const frozen = data?.frozen === true;
  const isClosed = period.is_closed === true;
  const topWorks = list(data?.top_works);
  const cats = list(data?.fan_favorite_categories);
  const monthly = list(data?.monthly);

  return (
    <>
      <Topbar title="สรุปรายปี Creator" back="/writer" showCoin={false} />
      <div className="pad collection-page">
        <div className="card pad muted">
          สรุปจากข้อมูลจริง (Qualified Reading / ผลงาน / ผู้ติดตาม) ตามเวลา Asia/Bangkok · ไม่ใช้ตัวเลขประมาณการ ·
          ไม่แสดงรายได้หรือข้อมูลรายบุคคลของนักอ่าน
        </div>

        <div className="card pad">
          <div className="collection-actions">
            <label className="field" style={{ margin: 0, minWidth: 220 }}>
              <span>ปี</span>
              <Select value={year} onChange={(v) => setYear(String(v))} options={yearOptions} aria-label="ปีที่สรุป" />
            </label>
            <button type="button" className="btn btn-ghost" disabled={loading} onClick={() => void load()}>
              <IconRefresh size={16} /><span>โหลดใหม่</span>
            </button>
          </div>
        </div>

        {loading ? (
          <div className="card pad muted">กำลังโหลด...</div>
        ) : unavailable || !data ? (
          <div className="card pad center">
            <IconInfo size={24} />
            <p>{unavailable || 'ไม่พบข้อมูล'}</p>
          </div>
        ) : (
          <>
            <div className="card pad">
              <div className="collection-card-head">
                <strong><IconCalendar size={16} /> ปี {year}</strong>
                <span style={{ display: 'inline-flex', gap: 6, flexWrap: 'wrap' }}>
                  <Badge kind={frozen ? 'ok' : 'note'}>
                    {frozen ? 'ปิดยอดแล้ว (Snapshot)' : 'ข้อมูลล่าสุด · ยังไม่ปิดยอด'}
                  </Badge>
                  {!isClosed ? <Badge>ปียังไม่สิ้นสุด</Badge> : null}
                </span>
              </div>
              {!isClosed ? (
                <p className="field-hint">ปีนี้ยังไม่จบ ตัวเลขเป็นข้อมูลถึงปัจจุบันและอาจเปลี่ยนแปลงได้</p>
              ) : null}
            </div>

            {!hasData ? (
              <div className="card pad center">
                <IconInfo size={24} />
                <p><strong>ข้อมูลยังไม่เพียงพอสำหรับปี {year}</strong></p>
                <p className="muted">
                  ยังไม่มีการเผยแพร่ผลงาน/ตอน ผู้ติดตามใหม่ หรือผู้อ่านที่เข้าเงื่อนไข Qualified Reading ในช่วงนี้
                  จึงไม่สร้างสรุปที่เป็นตัวเลขสมมติ
                </p>
                <Link to="/writer/stats" className="btn btn-ghost">ดูสถิติ Creator ปัจจุบัน</Link>
              </div>
            ) : (
              <>
                <div className="admin-grid-2">
                  {TOTAL_LABELS.map((t) => (
                    <div key={t.key} className="card pad">
                      <strong>{t.label}</strong>
                      <div style={{ fontSize: 28 }}>{n(totals[t.key])}</div>
                    </div>
                  ))}
                </div>

                <div className="card pad">
                  <strong>ผลงานที่มีผู้อ่านมากสุด</strong>
                  {topWorks.length === 0 ? (
                    <p className="muted">ยังมีข้อมูลผู้อ่านไม่เพียงพอ</p>
                  ) : (
                    <ol style={{ marginTop: 8 }}>
                      {topWorks.map((w) => (
                        <li key={String(w.work_id)}>
                          {String(w.title)} — ผู้อ่านไม่ซ้ำ {n(w.unique_readers)} · {n(w.unique_chapters_read)} ตอน
                        </li>
                      ))}
                    </ol>
                  )}
                </div>

                <div className="card pad">
                  <strong>หมวดหมู่ที่แฟนคลับอ่านจากผลงานของคุณ</strong>
                  {cats.length === 0 ? (
                    <p className="muted">ยังมีข้อมูลไม่เพียงพอ</p>
                  ) : (
                    <ul style={{ marginTop: 8 }}>
                      {cats.map((c) => (
                        <li key={String(c.slug)}>
                          {String(c.name || c.slug)} — {n(c.unique_chapters)} ตอน ({Number(c.percent) || 0}%)
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                {monthly.length > 0 ? (
                  <div className="card pad">
                    <strong>รายเดือน</strong>
                    <div style={{ overflowX: 'auto', marginTop: 8 }}>
                      <table className="admin-table">
                        <thead>
                          <tr>
                            <th>เดือน</th>
                            <th>ตอนที่เผยแพร่</th>
                            <th>ผู้อ่านไม่ซ้ำ</th>
                          </tr>
                        </thead>
                        <tbody>
                          {monthly.map((m) => (
                            <tr key={String(m.month)}>
                              <td>{MONTHS_TH[(Number(m.month) || 1) - 1] ?? String(m.month)}</td>
                              <td>{n(m.chapters_published)}</td>
                              <td>{n(m.unique_readers)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                ) : null}
              </>
            )}
          </>
        )}

        <div className="collection-actions" style={{ justifyContent: 'flex-start' }}>
          <Link to="/writer/identity" className="btn btn-ghost">Creator Identity Card</Link>
          <Link to="/writer/stats" className="btn btn-ghost">สถิติ Creator</Link>
        </div>
      </div>
    </>
  );
}
