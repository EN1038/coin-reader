import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { AdminModal, AdminPageHeader } from '../../components/AdminModal';
import { Badge } from '../../components/Badge';
import { Cover } from '../../components/CoverCard';
import { IconBack, IconExternalLink } from '../../components/icons';
import { PillMenu } from '../../components/PillMenu';
import { TextArea, TextInput } from '../../components/TextInput';
import { toast } from '../../components/Toast';
import { PageLoading } from '../../components/PageLoading';
import { AdminAuthorIdentityCard } from './AdminAuthorIdentityCard';
import { useApp } from '../../context/AppContext';
import {
  ageRatingLabel,
  contentStatusBadgeKind,
  contentStatusLabel,
  mockDb,
} from '../../lib/mock/store';
import { api, isMockMode } from '../../lib/supabase';
import type { AuthorRecord, WriterChapter, WriterWork } from '../../lib/types';
import { notifyError, notifyCode } from '../../lib/errors';
import { isEmailLike, isValidPenName, normalizePenName, PEN_NAME_MAX } from '../../lib/penName';

export function AdminAuthorDetailPage() {
  const { authorId } = useParams();
  const { isMock } = useApp();
  const useMock = isMock || isMockMode;
  const [tick, setTick] = useState(0);
  const [notifyWork, setNotifyWork] = useState<WriterWork | null>(null);
  const [notifyChapters, setNotifyChapters] = useState<WriterChapter[]>([]);
  const [chapterId, setChapterId] = useState('');
  const [message, setMessage] = useState('');
  const [realAuthor, setRealAuthor] = useState<AuthorRecord | null>(null);
  const [works, setWorks] = useState<WriterWork[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [suspendReason, setSuspendReason] = useState('ระงับโดยแอดมิน · ตรวจพฤติกรรม/เอกสาร');
  const [suspendOpen, setSuspendOpen] = useState(false);
  const [revokeReason, setRevokeReason] = useState('ถอดสิทธิ์ Creator โดยแอดมิน · ให้สมัครใหม่ในฐานะนักอ่าน');
  const [revokeOpen, setRevokeOpen] = useState(false);
  const [penOpen, setPenOpen] = useState(false);
  const [penDraft, setPenDraft] = useState('');
  const [suspendWork, setSuspendWork] = useState<WriterWork | null>(null);
  const [workSuspendReason, setWorkSuspendReason] = useState('เนื้อหาไม่เหมาะสม / ละเมิดเงื่อนไข');

  useEffect(() => {
    if (!authorId) return;
    let cancelled = false;
    setLoading(true);
    (async () => {
      try {
        if (useMock) {
          const a = mockDb.listAuthorsRegistry().find((x) => x.id === authorId) ?? null;
          if (cancelled) return;
          setRealAuthor(a as AuthorRecord | null);
          setWorks(a
            ? mockDb.listWriterWorks(a.id).map((w) => ({
                ...w,
                chapter_count: mockDb.listWriterChapters(w.id).length,
              }))
            : []);
        } else {
          const [authors, list] = await Promise.all([
            api.listAuthors('all'),
            api.listAuthorWorksForAdmin
              ? api.listAuthorWorksForAdmin(authorId)
              : Promise.resolve([] as WriterWork[]),
          ]);
          if (cancelled) return;
          setRealAuthor(authors.find((a) => a.id === authorId) ?? null);
          setWorks(list);
        }
      } catch (e) {
        if (!cancelled) {
          setRealAuthor(null);
          setWorks([]);
          notifyError(e);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [authorId, useMock, tick]);

  useEffect(() => {
    if (!notifyWork) {
      setNotifyChapters([]);
      return;
    }
    let cancelled = false;
    const load = useMock
      ? Promise.resolve(mockDb.listWriterChapters(notifyWork.id) as unknown as WriterChapter[])
      : api.listWriterChapters(notifyWork.id);
    load
      .then((chs) => {
        if (!cancelled) setNotifyChapters(chs);
      })
      .catch(() => {
        if (!cancelled) setNotifyChapters([]);
      });
    return () => { cancelled = true; };
  }, [notifyWork, useMock]);

  const author = realAuthor
    ? {
        id: realAuthor.id,
        user_id: realAuthor.user_id,
        display_name: realAuthor.display_name,
        status: realAuthor.status,
        bio: realAuthor.bio || '',
        content_types: realAuthor.content_types || [],
        preferred_genres: realAuthor.preferred_genres || [],
        portfolio_url: realAuthor.portfolio_url,
        marketing_code: realAuthor.marketing_code,
        reject_reason: realAuthor.reject_reason,
      }
    : undefined;

  function openSuspendWork(w: WriterWork) {
    setSuspendWork(w);
    setWorkSuspendReason('เนื้อหาไม่เหมาะสม / ละเมิดเงื่อนไข');
  }

  function closeSuspendWork() {
    setSuspendWork(null);
  }

  async function confirmSuspendWork() {
    if (!suspendWork) return;
    const note = workSuspendReason.trim();
    if (!note) {
      notifyCode('VAL-111');
      return;
    }
    setBusy(true);
    try {
      if (useMock) {
        mockDb.setWriterWorkStatus(suspendWork.id, 'suspended');
      } else if (api.setWorkStatus) {
        await api.setWorkStatus(suspendWork.id, 'suspended', note);
      } else {
        notifyCode('SYS-015');
        return;
      }
      toast.ok(`ระงับ · ${suspendWork.title}`);
      closeSuspendWork();
      setTick((n) => n + 1);
    } catch (e) {
      notifyError(e);
    } finally {
      setBusy(false);
    }
  }

  async function publishWork(w: WriterWork) {
    setBusy(true);
    try {
      if (useMock) {
        mockDb.setWriterWorkStatus(w.id, 'published');
      } else if (api.setWorkStatus) {
        await api.setWorkStatus(w.id, 'published');
      } else {
        notifyCode('SYS-015');
        return;
      }
      toast.ok(`เผยแพร่ · ${w.title}`);
      setTick((n) => n + 1);
    } catch (e) {
      notifyError(e);
    } finally {
      setBusy(false);
    }
  }

  async function suspendAuthor() {
    if (!author || !api.setAuthorStatus) {
      notifyCode('SYS-015');
      return;
    }
    setBusy(true);
    try {
      await api.setAuthorStatus(author.id, 'suspended', suspendReason.trim());
      toast.ok('ระงับ Creator แล้ว');
      setSuspendOpen(false);
      setTick((n) => n + 1);
    } catch (e) {
      notifyError(e);
    } finally {
      setBusy(false);
    }
  }

  async function revokeAuthor() {
    if (!author || !api.revokeCreator) {
      notifyCode('SYS-015');
      return;
    }
    setBusy(true);
    try {
      await api.revokeCreator(author.id, revokeReason.trim());
      toast.ok('ถอดสิทธิ์ Creator แล้ว · กลับเป็นนักอ่านและสมัครใหม่ได้');
      setRevokeOpen(false);
      setTick((n) => n + 1);
    } catch (e) {
      notifyError(e);
    } finally {
      setBusy(false);
    }
  }

  function openPenName() {
    if (!author) return;
    // An e-mail pen name must be replaced, so start empty instead of prefilling it.
    setPenDraft(isEmailLike(author.display_name) ? '' : author.display_name);
    setPenOpen(true);
  }

  async function savePenName() {
    if (!author || !api.adminSetAuthorPenName) {
      notifyCode('SYS-015');
      return;
    }
    if (!isValidPenName(penDraft)) {
      notifyCode('WRT-015');
      return;
    }
    setBusy(true);
    try {
      const updated = await api.adminSetAuthorPenName(author.id, normalizePenName(penDraft));
      setRealAuthor(updated);
      toast.ok(`เปลี่ยนนามปากกาเป็น "${updated.display_name}" แล้ว · อัปเดตบนทุกเรื่อง`);
      setPenOpen(false);
      setTick((n) => n + 1);
    } catch (e) {
      notifyError(e);
    } finally {
      setBusy(false);
    }
  }

  async function reactivateAuthor() {
    if (!author || !api.setAuthorStatus) {
      notifyCode('SYS-015');
      return;
    }
    setBusy(true);
    try {
      await api.setAuthorStatus(author.id, 'approved', 'เปิดใช้งานอีกครั้งโดยแอดมิน');
      toast.ok('เปิดใช้งาน Creator แล้ว');
      setTick((n) => n + 1);
    } catch (e) {
      notifyError(e);
    } finally {
      setBusy(false);
    }
  }

  function openNotify(w: WriterWork) {
    setNotifyWork(w);
    setChapterId('');
    setMessage('');
  }

  async function sendNotify(e: React.FormEvent) {
    e.preventDefault();
    if (!notifyWork || !author) return;
    if (!api.notifyWriterChapterIssue) {
      notifyCode('SYS-015');
      return;
    }
    setBusy(true);
    try {
      await api.notifyWriterChapterIssue({
        author_id: author.id,
        work_id: notifyWork.id,
        chapter_id: chapterId || null,
        message: message.trim() || 'กรุณาตรวจสอบเนื้อหาตอนนี้',
      });
      setNotifyWork(null);
      toast.ok(`ส่งแจ้งเตือนถึง ${author.display_name} แล้ว`);
    } catch (err) {
      notifyError(err);
    } finally {
      setBusy(false);
    }
  }

  if (loading) {
    return (
      <div className="admin-page">
        <PageLoading label="กำลังโหลดรายละเอียด Creator…" />
      </div>
    );
  }

  if (!author) {
    return (
      <div className="admin-page">
        <AdminPageHeader title="ไม่พบ Creator" />
        <Link to="/admin/authors" className="btn btn-ghost">
          <IconBack size={18} />
          <span>กลับจัดการ Creator</span>
        </Link>
      </div>
    );
  }

  const chapterOptions = notifyWork
    ? [
        { value: '', label: 'ทั้งเรื่อง (ไม่ระบุตอน)' },
        ...notifyChapters
          .slice()
          .sort((a, b) => a.number - b.number)
          .map((c) => ({
            value: c.id,
            label: `ตอนที่ ${c.number} · ${c.title || 'ไม่มีชื่อ'}`,
          })),
      ]
    : [];

  return (
    <div className="admin-page">
      <AdminPageHeader
        title={author.display_name}
        desc={`สถานะ ${author.status}${author.marketing_code ? ` · รหัส ${author.marketing_code}` : ''}`}
        action={(
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            <Link to="/admin/authors" className="btn btn-ghost btn-sm">
              <IconBack size={16} />
              <span>กลับ</span>
            </Link>
            <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={openPenName}>
              แก้นามปากกา
            </button>
            {author.status === 'approved' && (
              <>
                <button type="button" className="btn btn-danger btn-sm" disabled={busy} onClick={() => setSuspendOpen(true)}>
                  ระงับ Creator
                </button>
                <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => setRevokeOpen(true)}>
                  ถอดสิทธิ์ · ให้สมัครใหม่
                </button>
              </>
            )}
            {author.status === 'suspended' && (
              <>
                <button type="button" className="btn btn-primary btn-sm" disabled={busy} onClick={() => { void reactivateAuthor(); }}>
                  เปิดใช้งาน
                </button>
                <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => setRevokeOpen(true)}>
                  ถอดสิทธิ์ · ให้สมัครใหม่
                </button>
              </>
            )}
            {author.status === 'rejected' && (
              <button type="button" className="btn btn-primary btn-sm" disabled={busy} onClick={() => { void reactivateAuthor(); }}>
                เปิดใช้งาน
              </button>
            )}
          </div>
        )}
      />

      {(author.portfolio_url || author.reject_reason) && (
        <div className="muted" style={{ fontSize: 13, marginBottom: 12 }}>
          {author.portfolio_url && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
              <span>เพจ:</span>
              <a
                href={author.portfolio_url}
                target="_blank"
                rel="noreferrer"
                className="writer-text-link"
                style={{ wordBreak: 'break-all' }}
              >
                <span>{author.portfolio_url}</span>
                <IconExternalLink size={14} />
              </a>
            </div>
          )}
          {author.reject_reason && <div style={{ marginTop: 4 }}>เหตุผล: {author.reject_reason}</div>}
        </div>
      )}

      {author.id && <AdminAuthorIdentityCard authorId={author.id} />}

      <div className="card admin-table-card" style={{ marginTop: 14 }}>
        <div className="row-between" style={{ marginBottom: 12 }}>
          <h3 style={{ margin: 0, fontSize: 15 }}>ผลงานของ Creator</h3>
          <span className="muted" style={{ fontSize: 12 }}>{works.length} เรื่อง</span>
        </div>
        <table className="admin-table">
          <thead>
            <tr>
              <th>ปก</th>
              <th>เรื่อง</th>
              <th>หมวด</th>
              <th>เรท</th>
              <th>ตอน</th>
              <th>สถานะ</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {works.map((w) => (
              <tr key={w.id}>
                <td>
                  <Cover work={w} className="admin-cover-thumb" />
                </td>
                <td>
                  <div style={{ fontWeight: 700 }}>{w.title}</div>
                  {w.slug ? (
                    <div className="muted" style={{ fontSize: 11 }}>{w.slug}</div>
                  ) : null}
                </td>
                <td className="muted" style={{ fontSize: 13 }}>{w.category || '—'}</td>
                <td className="muted" style={{ fontSize: 13 }}>{ageRatingLabel(w.age_rating)}</td>
                <td>{w.chapter_count ?? 0}</td>
                <td>
                  <Badge kind={contentStatusBadgeKind(w.status)}>
                    {contentStatusLabel(w.status)}
                  </Badge>
                </td>
                <td>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                    {w.status === 'published' ? (
                      <button type="button" className="btn btn-danger btn-sm" disabled={busy} onClick={() => openSuspendWork(w)}>
                        ระงับ
                      </button>
                    ) : (
                      <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => { void publishWork(w); }}>
                        เผยแพร่
                      </button>
                    )}
                    <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => openNotify(w)}>
                      แจ้งปัญหา
                    </button>
                    {w.slug && (
                      <Link className="btn btn-ghost btn-sm" to={`/works/${w.slug}`} target="_blank" rel="noreferrer">
                        เปิดหน้าเรื่อง
                      </Link>
                    )}
                  </div>
                </td>
              </tr>
            ))}
            {!works.length && (
              <tr>
                <td colSpan={7} className="muted" style={{ textAlign: 'center', padding: 24 }}>
                  ยังไม่มีผลงาน
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <AdminModal open={penOpen} title="แก้นามปากกา" onClose={() => setPenOpen(false)}>
        <form
          className="admin-detail"
          onSubmit={(e) => { e.preventDefault(); void savePenName(); }}
        >
          <p className="muted" style={{ fontSize: 13, margin: '0 0 12px', lineHeight: 1.45 }}>
            นามปากกาปัจจุบัน: <strong>{author.display_name}</strong>
            <br />
            ชื่อใหม่จะแสดงบนทุกเรื่องของ Creator นี้ทันที · 1–80 ตัวอักษร ห้ามใช้อีเมล · ระบบบันทึกใน audit log
          </p>
          <div className="muted" style={{ fontSize: 12, marginBottom: 4 }}>นามปากกาใหม่</div>
          <TextInput
            value={penDraft}
            maxLength={PEN_NAME_MAX}
            onChange={(e) => setPenDraft(e.target.value)}
            aria-label="นามปากกาใหม่"
            autoFocus
          />
          <div className="admin-modal-actions">
            <button type="button" className="btn btn-ghost" onClick={() => setPenOpen(false)}>ยกเลิก</button>
            <button type="submit" className="btn btn-primary" disabled={busy || !penDraft.trim()}>
              บันทึก
            </button>
          </div>
        </form>
      </AdminModal>

      <AdminModal open={revokeOpen} title="ถอดสิทธิ์ Creator" onClose={() => setRevokeOpen(false)}>
        <div className="admin-detail">
          <p className="muted" style={{ fontSize: 13 }}>
            บัญชีจะกลับเป็นนักอ่าน · ต้องยื่นใบสมัคร Creator ใหม่ · เรื่องที่เผยแพร่จะถูกซ่อนจากแคตตาล็อก
          </p>
          <div style={{ marginTop: 12 }}>
            <div className="muted" style={{ fontSize: 12, marginBottom: 4 }}>เหตุผล *</div>
            <TextInput
              value={revokeReason}
              onChange={(e) => setRevokeReason(e.target.value)}
              aria-label="เหตุผลที่ถอดสิทธิ์ Creator"
            />
          </div>
          <div className="admin-modal-actions">
            <button type="button" className="btn btn-ghost" onClick={() => setRevokeOpen(false)}>ยกเลิก</button>
            <button type="button" className="btn btn-danger" disabled={busy} onClick={() => { void revokeAuthor(); }}>
              ยืนยันถอดสิทธิ์
            </button>
          </div>
        </div>
      </AdminModal>

      <AdminModal open={suspendOpen} title="ระงับ Creator" onClose={() => setSuspendOpen(false)}>
        <div className="admin-detail">
          <p className="muted" style={{ fontSize: 13 }}>
            เรื่องที่เผยแพร่ของ Creator นี้จะถูกระงับจากแคตตาล็อกด้วย
          </p>
          <div style={{ marginTop: 12 }}>
            <div className="muted" style={{ fontSize: 12, marginBottom: 4 }}>เหตุผล</div>
            <TextInput
              value={suspendReason}
              onChange={(e) => setSuspendReason(e.target.value)}
              aria-label="เหตุผลที่ระงับ Creator"
            />
          </div>
          <div className="admin-modal-actions">
            <button type="button" className="btn btn-ghost" onClick={() => setSuspendOpen(false)}>ยกเลิก</button>
            <button type="button" className="btn btn-danger" disabled={busy} onClick={() => { void suspendAuthor(); }}>
              ยืนยันระงับ
            </button>
          </div>
        </div>
      </AdminModal>

      <AdminModal
        open={!!suspendWork}
        title={suspendWork ? `ระงับเรื่อง · ${suspendWork.title}` : 'ระงับเรื่อง'}
        onClose={closeSuspendWork}
      >
        <div className="admin-detail">
          <p className="muted" style={{ fontSize: 13, margin: '0 0 12px', lineHeight: 1.45 }}>
            เรื่องจะถูกซ่อนจากแคตตาล็อก · กรอกเหตุผลเพื่อบันทึกในระบบ
          </p>
          <div>
            <div className="muted" style={{ fontSize: 12, marginBottom: 4 }}>เหตุผลที่ระงับ *</div>
            <TextInput
              value={workSuspendReason}
              onChange={(e) => setWorkSuspendReason(e.target.value)}
              placeholder="เช่น ละเมิดลิขสิทธิ์ / เนื้อหาไม่เหมาะสม"
              aria-label="เหตุผลที่ระงับเรื่อง"
            />
          </div>
          <div className="admin-modal-actions">
            <button type="button" className="btn btn-ghost" onClick={closeSuspendWork}>ยกเลิก</button>
            <button type="button" className="btn btn-danger" disabled={busy} onClick={() => { void confirmSuspendWork(); }}>
              {busy ? 'กำลังระงับ…' : 'ยืนยันระงับ'}
            </button>
          </div>
        </div>
      </AdminModal>

      <AdminModal open={!!notifyWork} title="แจ้ง Creator" onClose={() => setNotifyWork(null)}>
        <form className="admin-modal-form" onSubmit={(e) => { void sendNotify(e); }} style={{ display: 'grid', gap: 12 }}>
          <div>
            <div className="muted" style={{ fontSize: 12, marginBottom: 4 }}>ตอน</div>
            <PillMenu value={chapterId} options={chapterOptions} onChange={setChapterId} ariaLabel="เลือกตอน" />
          </div>
          <div>
            <div className="muted" style={{ fontSize: 12, marginBottom: 4 }}>ข้อความ</div>
            <TextArea
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              rows={3}
              aria-label="ข้อความแจ้ง Creator"
            />
          </div>
          <div className="admin-modal-actions">
            <button type="button" className="btn btn-ghost" onClick={() => setNotifyWork(null)}>ยกเลิก</button>
            <button type="submit" className="btn btn-primary" disabled={busy}>
              {busy ? 'กำลังส่ง…' : 'ส่ง'}
            </button>
          </div>
        </form>
      </AdminModal>
    </div>
  );
}
