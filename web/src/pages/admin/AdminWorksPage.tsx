import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Badge } from '../../components/Badge';
import { Cover } from '../../components/CoverCard';
import { AdminModal, AdminPageHeader } from '../../components/AdminModal';
import { PillMenu } from '../../components/PillMenu';
import { SearchInput, TextInput } from '../../components/TextInput';
import { useApp } from '../../context/AppContext';
import {
  ageRatingLabel,
  contentStatusBadgeKind,
  contentStatusLabel,
  mockDb,
  type WorkAdminStatus,
} from '../../lib/mock/store';
import type { WriterChapter } from '../../lib/types';
import { api, isMockMode } from '../../lib/supabase';
import { toast } from '../../components/Toast';
import { appErr, notifyError, notifyCode } from '../../lib/errors';

type FilterStatus = 'all' | WorkAdminStatus;

type WorkRow = {
  id: string;
  title: string;
  slug: string;
  kind: 'manga' | 'novel';
  cover_url?: string | null;
  original_title?: string;
  category: string;
  age_rating: string;
  status: WorkAdminStatus;
  origin?: 'original' | 'translation';
  updated_at: string;
  chapter_count: number;
};

function adminReadPath(work: Pick<WorkRow, 'id' | 'kind'>, chapterId: string) {
  return work.kind === 'manga'
    ? `/read/manga/${work.id}/${chapterId}`
    : `/read/novel/${work.id}/${chapterId}`;
}

const STATUS_OPTIONS: { value: FilterStatus; label: string }[] = [
  { value: 'all', label: 'ทุกสถานะ' },
  { value: 'published', label: 'เผยแพร่' },
  { value: 'pending_review', label: 'รอการตรวจสอบ' },
  { value: 'draft', label: 'ยังไม่เผยแพร่' },
  { value: 'suspended', label: 'ระงับ' },
  { value: 'takedown', label: 'ถอด' },
];

export function AdminWorksPage() {
  const { user, isMock } = useApp();
  const useMock = isMock || isMockMode;
  const [tick, setTick] = useState(0);
  const [q, setQ] = useState('');
  const [status, setStatus] = useState<FilterStatus>('all');
  const [selected, setSelected] = useState<WorkRow | null>(null);
  const [works, setWorks] = useState<WorkRow[]>([]);
  const [listLoading, setListLoading] = useState(true);
  const [detailChapters, setDetailChapters] = useState<WriterChapter[]>([]);
  const [detailLoading, setDetailLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [takedownOpen, setTakedownOpen] = useState(false);
  const [takedownReason, setTakedownReason] = useState('');

  useEffect(() => {
    let cancelled = false;
    setListLoading(true);
    const load = useMock
      ? api.adminListWorks!()
      : api.adminListWorks!();
    load
      .then((list) => {
        if (cancelled) return;
        setWorks(list.map((w) => ({
          id: w.id,
          title: w.title,
          slug: w.slug,
          kind: w.kind === 'manga' ? 'manga' : 'novel',
          cover_url: w.cover_url ?? null,
          original_title: w.original_title,
          category: w.category || '',
          age_rating: w.age_rating,
          status: w.status,
          origin: w.origin === 'translation' ? 'translation' : 'original',
          updated_at: String(w.updated_at || w.created_at || ''),
          chapter_count: w.chapter_count ?? 0,
        })));
      })
      .catch((e) => {
        if (cancelled) return;
        setWorks([]);
        notifyError(e);
      })
      .finally(() => {
        if (!cancelled) setListLoading(false);
      });
    return () => { cancelled = true; };
  }, [useMock, tick]);

  useEffect(() => {
    if (!selected) {
      setDetailChapters([]);
      return;
    }
    let cancelled = false;
    setDetailLoading(true);
    const load = useMock
      ? Promise.resolve(mockDb.listWriterChapters(selected.id))
      : api.listWriterChapters(selected.id);
    load
      .then((chs) => {
        if (!cancelled) setDetailChapters(chs as WriterChapter[]);
      })
      .catch((e) => {
        if (!cancelled) {
          setDetailChapters([]);
          notifyError(e);
        }
      })
      .finally(() => {
        if (!cancelled) setDetailLoading(false);
      });
    return () => { cancelled = true; };
  }, [selected, useMock, tick]);

  const rows = useMemo(() => {
    const qq = q.trim().toLowerCase();
    return works
      .filter((w) => (status === 'all' ? true : w.status === status))
      .filter((w) => {
        if (!qq) return true;
        return (
          w.title.toLowerCase().includes(qq) ||
          w.slug.toLowerCase().includes(qq) ||
          (w.original_title || '').toLowerCase().includes(qq) ||
          (w.category || '').toLowerCase().includes(qq)
        );
      })
      .sort((a, b) => (b.updated_at || '').localeCompare(a.updated_at || ''));
  }, [works, q, status]);

  async function applyWorkStatus(id: string, next: WorkAdminStatus, note?: string) {
    if (useMock) {
      mockDb.setWriterWorkStatus(
        id,
        next,
        user ? { id: user.id, name: user.display_name || user.email || 'แอดมิน' } : undefined,
        note,
      );
    } else if (api.setWorkStatus) {
      await api.setWorkStatus(id, next, note);
    } else {
      throw appErr('SYS-015');
    }
    setTick((n) => n + 1);
    setSelected((prev) => (prev && prev.id === id ? { ...prev, status: next } : prev));
  }

  async function setStatusOf(id: string, next: WorkAdminStatus, note?: string) {
    setBusy(true);
    try {
      await applyWorkStatus(id, next, note);
      const labels: Record<WorkAdminStatus, string> = {
        published: 'เผยแพร่แล้ว',
        draft: 'เป็นแบบร่างแล้ว',
        pending_review: 'รอตรวจแล้ว',
        suspended: 'ระงับเรื่องแล้ว',
        takedown: 'ถอดเรื่องแล้ว',
      };
      toast.ok(labels[next] || 'อัปเดตสถานะแล้ว');
    } catch (e) {
      notifyError(e);
    } finally {
      setBusy(false);
    }
  }

  function openTakedown() {
    setTakedownReason('');
    setTakedownOpen(true);
  }

  function closeTakedown() {
    setTakedownOpen(false);
    setTakedownReason('');
  }

  async function confirmTakedown() {
    if (!selected) return;
    const note = takedownReason.trim();
    if (note.length < 3) {
      notifyCode('VAL-214');
      return;
    }
    await setStatusOf(selected.id, 'takedown', note);
    closeTakedown();
  }

  async function approveSelected(work: WorkRow) {
    setBusy(true);
    try {
      if (useMock) {
        await applyWorkStatus(work.id, 'published');
        toast.ok('อนุมัติเรื่องแล้ว (mock)');
      } else if (api.adminApproveWork) {
        const r = await api.adminApproveWork(work.id);
        toast.ok(`อนุมัติเรื่องแล้ว · เผยแพร่ ${r.chapters_approved} ตอน`);
      } else {
        notifyCode('SYS-015');
        return;
      }
      setSelected(null);
      setTick((n) => n + 1);
    } catch (e) {
      notifyError(e);
    } finally {
      setBusy(false);
    }
  }

  async function rejectSelected(work: WorkRow) {
    setBusy(true);
    try {
      if (useMock) {
        await applyWorkStatus(work.id, 'draft');
        toast.ok('ส่งกลับเป็นแบบร่างแล้ว (mock)');
      } else if (api.adminRejectWork) {
        await api.adminRejectWork(work.id, 'แอดมินส่งกลับเป็นแบบร่าง');
        toast.ok('ส่งเรื่องกลับเป็นแบบร่างแล้ว');
      } else {
        notifyCode('SYS-015');
        return;
      }
      setSelected(null);
      setTick((n) => n + 1);
    } catch (e) {
      notifyError(e);
    } finally {
      setBusy(false);
    }
  }

  const pendingCount = detailChapters.filter((c) => c.status === 'pending_review').length;

  return (
    <div className="admin-page">
      <AdminPageHeader
        title="ผลงาน"
        desc="อนุมัติเป็นรายเรื่อง · ไม่ตรวจรายตอน"
      />

      <div className="admin-toolbar">
        <SearchInput
          variant="pill"
          size="sm"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onClear={() => setQ('')}
          placeholder="ค้นหาชื่อ / slug / หมวด"
          aria-label="ค้นหาผลงาน"
        />
        <PillMenu
          value={status}
          options={STATUS_OPTIONS}
          onChange={setStatus}
          ariaLabel="กรองสถานะ"
        />
        <span className="muted" style={{ fontSize: 12 }}>{rows.length} รายการ</span>
      </div>

      <div className="card admin-table-card">
        <table className="admin-table">
          <thead>
            <tr>
              <th>ปก</th>
              <th>เรื่อง</th>
              <th>ประเภท</th>
              <th>หมวด</th>
              <th>เรท</th>
              <th>ตอน</th>
              <th>สถานะ</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {rows.map((w) => (
              <tr key={w.id}>
                <td>
                  <Cover work={w} className="admin-cover-thumb" />
                </td>
                <td>
                  <div style={{ fontWeight: 600 }}>{w.title}</div>
                  <div className="muted" style={{ fontSize: 11 }}>{w.slug}</div>
                </td>
                <td>
                  <Badge kind={w.origin === 'translation' ? 'ex' : 'ok'}>
                    {w.origin === 'translation' ? 'Fan-Comic' : 'Original'}
                  </Badge>
                </td>
                <td>{w.category || '—'}</td>
                <td>{ageRatingLabel(w.age_rating as never) || w.age_rating}</td>
                <td>{w.chapter_count || '—'}</td>
                <td>
                  <Badge kind={contentStatusBadgeKind(w.status)}>
                    {contentStatusLabel(w.status)}
                  </Badge>
                </td>
                <td>
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => setSelected(w)}>
                    รายละเอียด
                  </button>
                </td>
              </tr>
            ))}
            {listLoading && (
              <tr><td colSpan={8} className="muted" style={{ padding: 20 }}>กำลังโหลด…</td></tr>
            )}
            {!listLoading && !rows.length && (
              <tr><td colSpan={8} className="muted" style={{ padding: 20 }}>ยังไม่มีผลงาน</td></tr>
            )}
          </tbody>
        </table>
      </div>

      <AdminModal
        open={!!selected}
        title={selected ? `ผลงาน · ${selected.title}` : ''}
        onClose={() => setSelected(null)}
        wide
      >
        {selected && (
          <div className="admin-detail">
            <div className="admin-detail-grid">
              <div>
                <div className="muted" style={{ fontSize: 12 }}>ชื่อเรื่อง</div>
                <div>{selected.title}</div>
              </div>
              <div>
                <div className="muted" style={{ fontSize: 12 }}>สถานะเรื่อง</div>
                <Badge kind={contentStatusBadgeKind(selected.status)}>
                  {contentStatusLabel(selected.status)}
                </Badge>
              </div>
              <div>
                <div className="muted" style={{ fontSize: 12 }}>Slug</div>
                <div style={{ fontSize: 13 }}>{selected.slug}</div>
              </div>
              <div>
                <div className="muted" style={{ fontSize: 12 }}>ชื่อต้นฉบับ</div>
                <div>{selected.original_title || '—'}</div>
              </div>
              <div>
                <div className="muted" style={{ fontSize: 12 }}>ที่มาของผลงาน</div>
                <Badge kind={selected.origin === 'translation' ? 'ex' : 'ok'}>
                  {selected.origin === 'translation' ? 'Fan-Comic' : 'Original ต้นฉบับ'}
                </Badge>
              </div>
              <div>
                <div className="muted" style={{ fontSize: 12 }}>หมวด</div>
                <div>{selected.category || '—'}</div>
              </div>
              <div>
                <div className="muted" style={{ fontSize: 12 }}>เรทอายุ</div>
                <div>{ageRatingLabel(selected.age_rating as never) || selected.age_rating}</div>
              </div>
            </div>

            <div style={{ marginTop: 16 }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 8 }}>
                <strong style={{ fontFamily: 'var(--font-head)' }}>ตอนในเรื่อง</strong>
                {pendingCount > 0 && (
                  <Badge kind="note">รอตรวจ {pendingCount} ตอน</Badge>
                )}
              </div>
              {detailLoading && <p className="muted" style={{ fontSize: 13 }}>กำลังโหลดตอน…</p>}
              {!detailLoading && !detailChapters.length && (
                <p className="muted" style={{ fontSize: 13 }}>ยังไม่มีตอน</p>
              )}
              {!detailLoading && !!detailChapters.length && (
                <div className="admin-list" style={{ maxHeight: 280, overflow: 'auto' }}>
                  {detailChapters
                    .slice()
                    .sort((a, b) => a.number - b.number)
                    .map((c) => (
                      <div key={c.id} className="admin-list-item" style={{ alignItems: 'center' }}>
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ fontWeight: 600 }}>ตอน {c.number} · {c.title || 'ไม่มีชื่อ'}</div>
                          <div className="muted" style={{ fontSize: 12 }}>
                            {c.pricing === 'coin' ? `${c.coin_price} Gold` : 'ฟรี'}
                            {c.publish_at ? ` · ตั้งเวลา ${new Date(c.publish_at).toLocaleString('th-TH')}` : ''}
                          </div>
                        </div>
                        <Badge kind={contentStatusBadgeKind(c.status)}>
                          {contentStatusLabel(c.status)}
                        </Badge>
                        <Link
                          className="btn btn-ghost btn-sm"
                          to={adminReadPath(selected, c.id)}
                          target="_blank"
                          rel="noreferrer"
                        >
                          เปิดอ่าน
                        </Link>
                      </div>
                    ))}
                </div>
              )}
            </div>

            <div className="admin-modal-actions" style={{ justifyContent: 'flex-start', gap: 8, flexWrap: 'wrap' }}>
              <button type="button" className="btn btn-ghost" onClick={() => setSelected(null)}>ปิด</button>
              <Link className="btn btn-ghost" to={`/works/${selected.slug}`} target="_blank" rel="noreferrer">
                เปิดหน้าเรื่อง
              </Link>
              {selected.status !== 'published' && (
                <span className="muted" style={{ fontSize: 12, alignSelf: 'center' }}>
                  (แอดมินดูตัวอย่างได้ · ผู้อ่านทั่วไปยังไม่เห็น)
                </span>
              )}
              {selected.status === 'pending_review' && (
                <>
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={busy || detailLoading}
                    onClick={() => { void approveSelected(selected); }}
                  >
                    {busy
                      ? 'กำลังอนุมัติ…'
                      : `อนุมัติเรื่อง${pendingCount ? ` · ${pendingCount} ตอน` : ''}`}
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost"
                    disabled={busy || detailLoading}
                    onClick={() => { void rejectSelected(selected); }}
                  >
                    ส่งกลับเป็นร่าง
                  </button>
                </>
              )}
              {selected.status !== 'pending_review' && (
                <>
                  {selected.status !== 'published' && (
                    <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => { void setStatusOf(selected.id, 'published'); }}>เผยแพร่</button>
                  )}
                  {selected.status !== 'draft' && (
                    <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => { void setStatusOf(selected.id, 'draft'); }}>ยังไม่เผยแพร่</button>
                  )}
                  {selected.status !== 'suspended' && (
                    <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => { void setStatusOf(selected.id, 'suspended'); }}>ระงับ</button>
                  )}
                  {selected.status !== 'takedown' && (
                    <button type="button" className="btn btn-danger btn-sm" disabled={busy} onClick={openTakedown}>Takedown</button>
                  )}
                </>
              )}
            </div>
          </div>
        )}
      </AdminModal>

      <AdminModal
        open={takedownOpen && !!selected}
        title={selected ? `Takedown · ${selected.title}` : 'Takedown'}
        onClose={closeTakedown}
      >
        <div className="admin-detail">
          <p className="muted" style={{ fontSize: 13, margin: '0 0 12px', lineHeight: 1.45 }}>
            เรื่องจะถูกถอดจากแคตตาล็อก · ต้องกรอกเหตุผลเพื่อบันทึกในระบบ (ไม่คืน Gold ผู้อ่าน)
          </p>
          <div>
            <div className="muted" style={{ fontSize: 12, marginBottom: 4 }}>เหตุผลที่ถอด *</div>
            <TextInput
              value={takedownReason}
              onChange={(e) => setTakedownReason(e.target.value)}
              placeholder="เช่น ละเมิดลิขสิทธิ์ตามคำร้อง / เนื้อหาผิดกฎหมาย"
              aria-label="เหตุผลที่ถอดเรื่อง"
            />
          </div>
          <div className="admin-modal-actions">
            <button type="button" className="btn btn-ghost" onClick={closeTakedown}>ยกเลิก</button>
            <button type="button" className="btn btn-danger" disabled={busy} onClick={() => { void confirmTakedown(); }}>
              {busy ? 'กำลังถอด…' : 'ยืนยัน Takedown'}
            </button>
          </div>
        </div>
      </AdminModal>
    </div>
  );
}
