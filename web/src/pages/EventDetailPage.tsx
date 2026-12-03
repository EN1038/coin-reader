import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Topbar } from '../components/Topbar';
import { toast } from '../components/Toast';
import { useApp } from '../context/AppContext';
import { api } from '../lib/supabase';
import { notifyError } from '../lib/errors';

export function EventDetailPage() {
  const { slug } = useParams();
  const { user } = useApp();
  const [ev, setEv] = useState<Record<string, unknown> | null>(null);
  const [progress, setProgress] = useState<Record<string, unknown> | null>(null);
  const [busy, setBusy] = useState(false);

  async function load() {
    if (!slug || !api.collectionGetEvent) return;
    try {
      const data = await api.collectionGetEvent(slug);
      setEv(data);
      if (user && data?.id && api.collectionEventProgress) {
        setProgress(await api.collectionEventProgress(String(data.id)));
      }
    } catch (err) {
      notifyError(err);
    }
  }

  useEffect(() => { void load(); }, [slug, user?.id]);

  async function optIn() {
    if (!ev?.id || !api.collectionOptInEvent) return;
    setBusy(true);
    try {
      await api.collectionOptInEvent(String(ev.id));
      toast.ok('เข้าร่วมกิจกรรมแล้ว');
      await load();
    } catch (err) {
      notifyError(err);
    } finally {
      setBusy(false);
    }
  }

  if (!ev) {
    return (
      <>
        <Topbar title="กิจกรรม" back="/events" showCoin={false} />
        <div className="pad"><div className="card pad muted">กำลังโหลดหรือไม่พบกิจกรรม</div></div>
      </>
    );
  }

  const rewards = (Array.isArray(ev.rewards) ? ev.rewards : []) as Array<Record<string, unknown>>;
  const rules = (Array.isArray(ev.rules) ? ev.rules : []) as Array<Record<string, unknown>>;
  const isOptIn = String(ev.participation_mode) === 'opt_in';
  const joined = Boolean(progress?.participating || progress?.opted_in);

  return (
    <>
      <Topbar title={String(ev.name)} back="/events" showCoin={false} />
      <div className="pad collection-page">
        <div className="card pad">
          <p className="muted">{String(ev.description || '')}</p>
          <div className="muted" style={{ fontSize: 13 }}>
            {new Date(String(ev.starts_at)).toLocaleString('th-TH', { timeZone: 'Asia/Bangkok' })}
            {' – '}
            {new Date(String(ev.ends_at)).toLocaleString('th-TH', { timeZone: 'Asia/Bangkok' })}
            {ev.claim_ends_at ? ` · รับของถึง ${new Date(String(ev.claim_ends_at)).toLocaleString('th-TH', { timeZone: 'Asia/Bangkok' })}` : ''}
          </div>
          <div className="collection-meta-row" style={{ marginTop: 8 }}>
            <span>{String(ev.event_type)}</span>
            <span>{isOptIn ? 'Opt-in' : 'Auto Tracking'}</span>
            <span>{String(ev.status)}</span>
          </div>
        </div>

        <div className="card pad">
          <h2>เงื่อนไข</h2>
          {rules.length === 0 ? <p className="muted">ไม่มีเงื่อนไขเพิ่มเติม</p> : (
            <ul>{rules.map((r, i) => (
              <li key={i}>{String(r.rule_type)} {r.target_value != null ? `· เป้าหมาย ${String(r.target_value)}` : ''}</li>
            ))}
            </ul>
          )}
        </div>

        <div className="card pad">
          <h2>ของรางวัล</h2>
          {rewards.length === 0 ? <p className="muted">ยังไม่มีของรางวัล</p> : (
            <ul>{rewards.map((r, i) => (
              <li key={i}>{String(r.name || r.collection_item_id)} {r.is_limited ? '(Limited)' : ''}</li>
            ))}
            </ul>
          )}
        </div>

        {user && progress ? (
          <div className="card pad">
            <h2>ความคืบหน้า</h2>
            <pre style={{ whiteSpace: 'pre-wrap', fontSize: 12 }}>{JSON.stringify(progress, null, 2)}</pre>
          </div>
        ) : null}

        {isOptIn && user ? (
          <button type="button" className="btn btn-primary" disabled={busy || joined} onClick={() => void optIn()}>
            {joined ? 'เข้าร่วมแล้ว' : 'เข้าร่วมกิจกรรม'}
          </button>
        ) : null}
        {!user ? <Link to={`/auth/login?next=/events/${slug}`} className="btn btn-ghost">เข้าสู่ระบบเพื่อติดตามความคืบหน้า</Link> : null}
      </div>
    </>
  );
}
