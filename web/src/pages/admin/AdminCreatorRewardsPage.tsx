import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Select } from '../../components/Select';
import { TextInput } from '../../components/TextInput';
import { CollectionAssetImage } from '../../components/CollectionAssetImage';
import { toast } from '../../components/Toast';
import { errMessage } from '../../context/AppContext';
import { api } from '../../lib/supabase';

export function AdminCreatorRewardsPage() {
  const [rows, setRows] = useState<Array<Record<string, unknown>>>([]);
  const [status, setStatus] = useState('pending_review');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [revisions, setRevisions] = useState<Array<Record<string, unknown>>>([]);
  const [history, setHistory] = useState<Array<Record<string, unknown>>>([]);

  async function load() {
    if (!api.adminListCreatorRewards) return;
    try {
      setRows(await api.adminListCreatorRewards(status || null, 100));
    } catch (err) {
      toast.error(errMessage(err));
    }
  }

  useEffect(() => { void load(); }, [status]);

  async function openDetail(id: string) {
    setSelected(id);
    try {
      const [revs, hist] = await Promise.all([
        api.adminListRewardRevisions?.(id) ?? Promise.resolve([]),
        api.adminListRewardReviewHistory?.(id) ?? Promise.resolve([]),
      ]);
      setRevisions(revs);
      setHistory(hist);
    } catch (err) {
      toast.error(errMessage(err));
    }
  }

  async function review(id: string, action: string) {
    if (!api.adminReviewCreatorReward) return;
    if ((action === 'reject' || action === 'suspend') && !note.trim()) {
      toast.error('ระบุเหตุผลสำหรับปฏิเสธหรือระงับ');
      return;
    }
    setBusy(true);
    try {
      await api.adminReviewCreatorReward(id, action, note);
      toast.ok(action === 'approve' ? 'อนุมัติแล้ว' : action === 'reject' ? 'ปฏิเสธแล้ว' : 'ระงับแล้ว');
      setNote('');
      await load();
      if (selected === id) await openDetail(id);
    } catch (err) {
      toast.error(errMessage(err));
    } finally {
      setBusy(false);
    }
  }

  const live = selected ? rows.find((r) => String(r.id) === selected) : null;
  const pendingRev = revisions.find((r) => String(r.review_status) === 'pending_review');
  const liveRev = revisions.find((r) => Number(r.revision) === Number(live?.live_revision));

  return (
    <div className="pad">
      <div className="admin-section-head">
        <div>
          <h1>Creator Fan Rewards</h1>
          <p className="muted">ห้ามอนุมัติของรางวัลที่ตนเองส่งตรวจ · เปรียบเทียบ Revision ก่อนอนุมัติ</p>
        </div>
        <Link to="/admin/collection" className="btn btn-ghost">กลับ Collection</Link>
      </div>
      <label className="field">
        <span>สถานะ</span>
        <Select
          value={status}
          onChange={(v) => setStatus(String(v ?? ''))}
          options={[
            { value: 'pending_review', label: 'รอตรวจ' },
            { value: 'approved', label: 'อนุมัติแล้ว' },
            { value: 'rejected', label: 'ปฏิเสธ' },
            { value: 'suspended', label: 'ระงับ' },
            { value: 'draft', label: 'Draft' },
            { value: '', label: 'ทั้งหมด' },
          ]}
          aria-label="status"
        />
      </label>
      <label className="field">
        <span>หมายเหตุ (ปฏิเสธ/ระงับ)</span>
        <TextInput value={note} onChange={(e) => setNote(e.target.value)} />
      </label>
      <div style={{ display: 'grid', gap: 12, gridTemplateColumns: 'minmax(0,1fr) minmax(0,1.2fr)' }}>
        <div style={{ display: 'grid', gap: 12 }}>
          {rows.length === 0 ? <div className="card pad muted">ไม่มีรายการ</div> : rows.map((r) => (
            <div key={String(r.id)} className={`card pad ${selected === String(r.id) ? 'on' : ''}`}>
              <button type="button" className="btn btn-ghost" style={{ padding: 0 }} onClick={() => void openDetail(String(r.id))}>
                <strong>{String(r.title)}</strong>
              </button>
              <div className="muted" style={{ fontSize: 13 }}>
                {String(r.item_type)} · {String(r.eligibility_rule)} · rarity {String(r.proposed_rarity)} · {String(r.review_status)}
                {r.pending_revision ? ` · pending rev ${String(r.pending_revision)}` : ''}
              </div>
              <div className="muted" style={{ fontSize: 12 }}>
                Creator {String(r.creator_user_id).slice(0, 8)}… · Work {r.work_id ? `${String(r.work_id).slice(0, 8)}…` : '—'}
                · live rev {String(r.live_revision ?? 1)}
              </div>
              {r.rights_source ? <div className="muted">สิทธิ์ภาพ: {String(r.rights_source)}</div> : null}
              {r.review_status === 'pending_review' ? (
                <div className="collection-actions" style={{ marginTop: 8 }}>
                  <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void review(String(r.id), 'approve')}>อนุมัติ</button>
                  <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => void review(String(r.id), 'reject')}>ปฏิเสธ</button>
                </div>
              ) : null}
              {r.review_status === 'approved' ? (
                <div className="collection-actions" style={{ marginTop: 8 }}>
                  <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => void review(String(r.id), 'suspend')}>ระงับการแจก/แสดงผล</button>
                </div>
              ) : null}
            </div>
          ))}
        </div>

        <div className="card pad">
          {!selected || !live ? (
            <p className="muted">เลือกของรางวัลเพื่อเปรียบเทียบ Revision และดูประวัติ</p>
          ) : (
            <>
              <h2 style={{ marginTop: 0 }}>Revision Compare</h2>
              <div className="admin-grid-2">
                <div>
                  <h3>Live (rev {String(live.live_revision ?? 1)})</h3>
                  <pre style={{ whiteSpace: 'pre-wrap', fontSize: 12, maxHeight: 240, overflow: 'auto' }}>
                    {JSON.stringify(liveRev?.snapshot || live, null, 2)}
                  </pre>
                  <CollectionAssetImage
                    src={undefined}
                    alt="live"
                    fallbackLabel={String((liveRev as { preview_object_path?: string } | undefined)?.preview_object_path || live.preview_object_path || 'ไม่มีภาพ live')}
                  />
                </div>
                <div>
                  <h3>Pending {(pendingRev ? `rev ${String(pendingRev.revision)}` : '—')}</h3>
                  <pre style={{ whiteSpace: 'pre-wrap', fontSize: 12, maxHeight: 240, overflow: 'auto' }}>
                    {pendingRev ? JSON.stringify(pendingRev.snapshot || pendingRev, null, 2) : 'ไม่มี pending revision'}
                  </pre>
                </div>
              </div>
              <h3>ประวัติการตรวจสอบ</h3>
              {history.length === 0 ? <p className="muted">ยังไม่มีประวัติ</p> : (
                <ul style={{ fontSize: 13 }}>
                  {history.map((h) => (
                    <li key={String(h.id)}>
                      <strong>{String(h.action)}</strong> · rev {String(h.revision ?? '—')} · {String(h.note || '')}
                      <div className="muted">{h.created_at ? new Date(String(h.created_at)).toLocaleString('th-TH') : ''}</div>
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
