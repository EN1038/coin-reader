import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Select } from '../../components/Select';
import { TextInput } from '../../components/TextInput';
import { toast } from '../../components/Toast';
import { errMessage } from '../../context/AppContext';
import { api } from '../../lib/supabase';

const EVENT_TYPES = [
  { value: 'website_launch', label: 'Website Launch' },
  { value: 'anniversary', label: 'Anniversary' },
  { value: 'seasonal', label: 'Seasonal' },
  { value: 'genre_reading', label: 'Genre Reading' },
  { value: 'canvas_celebration', label: 'Canvas Celebration' },
  { value: 'creator_collaboration', label: 'Creator Collaboration' },
  { value: 'community_celebration', label: 'Community Celebration' },
  { value: 'special_collection', label: 'Special Collection' },
];

export function AdminEventsPage() {
  const [rows, setRows] = useState<Array<Record<string, unknown>>>([]);
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState({
    slug: '',
    name: '',
    description: '',
    event_type: 'seasonal',
    participation_mode: 'auto_tracking',
    visibility: 'public',
    starts_at: '',
    ends_at: '',
    claim_ends_at: '',
    target_audience: 'all',
  });

  async function load() {
    if (!api.adminListEvents) return;
    try {
      setRows(await api.adminListEvents());
    } catch (err) {
      toast.error(errMessage(err));
    }
  }

  useEffect(() => { void load(); }, []);

  async function save() {
    if (!api.adminUpsertEvent) return;
    if (!draft.slug.trim() || !draft.name.trim()) {
      toast.error('กรอก slug และชื่อ');
      return;
    }
    setBusy(true);
    try {
      await api.adminUpsertEvent({
        ...draft,
        status: 'draft',
      });
      toast.ok('บันทึกกิจกรรม (Draft)');
      setDraft({ ...draft, slug: '', name: '', description: '' });
      await load();
    } catch (err) {
      toast.error(errMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function setStatus(id: string, status: string) {
    if (!api.adminSetEventStatus) return;
    setBusy(true);
    try {
      await api.adminSetEventStatus(id, status);
      toast.ok(`สถานะ → ${status}`);
      await load();
    } catch (err) {
      toast.error(errMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="pad">
      <div className="admin-section-head">
        <div>
          <h1>Events</h1>
          <p className="muted">ไม่มี Battle Pass / XP / Daily Mission · ใช้ Asia/Bangkok แสดงผล</p>
        </div>
        <Link to="/admin/collection" className="btn btn-ghost">กลับ Collection</Link>
      </div>

      <div className="card pad">
        <h2>สร้างกิจกรรม</h2>
        <label className="field"><span>Slug</span>
          <TextInput value={draft.slug} onChange={(e) => setDraft({ ...draft, slug: e.target.value })} />
        </label>
        <label className="field"><span>ชื่อ</span>
          <TextInput value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
        </label>
        <label className="field"><span>รายละเอียด</span>
          <textarea className="textarea" value={draft.description} onChange={(e) => setDraft({ ...draft, description: e.target.value })} />
        </label>
        <label className="field"><span>ประเภท</span>
          <Select value={draft.event_type} onChange={(v) => setDraft({ ...draft, event_type: String(v) })} options={EVENT_TYPES} aria-label="type" />
        </label>
        <label className="field"><span>Participation</span>
          <Select
            value={draft.participation_mode}
            onChange={(v) => setDraft({ ...draft, participation_mode: String(v) })}
            options={[
              { value: 'auto_tracking', label: 'Auto Tracking' },
              { value: 'opt_in', label: 'Opt-in' },
            ]}
            aria-label="mode"
          />
        </label>
        <label className="field"><span>เริ่ม</span>
          <TextInput type="datetime-local" value={draft.starts_at} onChange={(e) => setDraft({ ...draft, starts_at: e.target.value })} />
        </label>
        <label className="field"><span>สิ้นสุด</span>
          <TextInput type="datetime-local" value={draft.ends_at} onChange={(e) => setDraft({ ...draft, ends_at: e.target.value })} />
        </label>
        <label className="field"><span>Claim End</span>
          <TextInput type="datetime-local" value={draft.claim_ends_at} onChange={(e) => setDraft({ ...draft, claim_ends_at: e.target.value })} />
        </label>
        <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void save()}>บันทึก Draft</button>
      </div>

      <div style={{ display: 'grid', gap: 12, marginTop: 16 }}>
        {rows.length === 0 ? <div className="card pad muted">ยังไม่มีกิจกรรม</div> : rows.map((r) => (
          <div key={String(r.id)} className="card pad">
            <strong>{String(r.name)}</strong>
            <div className="muted" style={{ fontSize: 13 }}>
              /{String(r.slug)} · {String(r.event_type)} · {String(r.participation_mode)} · {String(r.status)}
            </div>
            <div className="collection-actions" style={{ marginTop: 8, display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {['scheduled', 'active', 'ended', 'cancelled', 'archived'].map((s) => (
                <button key={s} type="button" className="btn btn-ghost" disabled={busy} onClick={() => void setStatus(String(r.id), s)}>{s}</button>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
