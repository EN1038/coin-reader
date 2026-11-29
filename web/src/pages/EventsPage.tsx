import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Topbar } from '../components/Topbar';
import { toast } from '../components/Toast';
import { errMessage } from '../context/AppContext';
import { api } from '../lib/supabase';

type Ev = Record<string, unknown>;

function bangkok(ts?: unknown) {
  if (!ts) return '—';
  return new Date(String(ts)).toLocaleString('th-TH', { timeZone: 'Asia/Bangkok' });
}

export function EventsPage() {
  const [rows, setRows] = useState<Ev[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (!api.collectionListEvents) {
        setLoading(false);
        return;
      }
      try {
        const data = await api.collectionListEvents();
        if (!cancelled) setRows(data);
      } catch (err) {
        if (!cancelled) toast.error(errMessage(err));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, []);

  const active = rows.filter((e) => String(e.phase || e.status) === 'active' || String(e.status) === 'active');
  const upcoming = rows.filter((e) => String(e.phase || e.status) === 'scheduled' || String(e.status) === 'scheduled');
  const past = rows.filter((e) => ['ended', 'archived', 'cancelled'].includes(String(e.phase || e.status)));

  function section(title: string, list: Ev[]) {
    if (!list.length) return null;
    return (
      <section style={{ marginBottom: 24 }}>
        <h2>{title}</h2>
        <div className="collection-grid">
          {list.map((e) => (
            <Link key={String(e.id || e.slug)} to={`/events/${String(e.slug)}`} className="collection-card" style={{ textDecoration: 'none', color: 'inherit' }}>
              <div className="collection-card-body">
                <strong>{String(e.name)}</strong>
                <div className="muted" style={{ fontSize: 13 }}>{String(e.description || '').slice(0, 120)}</div>
                <div className="muted" style={{ fontSize: 12 }}>{bangkok(e.starts_at)} – {bangkok(e.ends_at)}</div>
                <div className="collection-meta-row">
                  <span>{String(e.event_type)}</span>
                  <span>{String(e.participation_mode)}</span>
                </div>
              </div>
            </Link>
          ))}
        </div>
      </section>
    );
  }

  return (
    <>
      <Topbar title="กิจกรรม" back="/" showCoin={false} />
      <div className="pad collection-page">
        <div className="card pad muted">
          กิจกรรมสมัครใจ — ไม่มี Daily/Weekly Mission, Battle Pass, XP หรือ Leaderboard · ไม่บังคับอ่านทุกวัน
        </div>
        {loading ? <div className="card pad muted">กำลังโหลด...</div> : (
          <>
            {section('กำลังดำเนินการ', active)}
            {section('กำลังจะมาถึง', upcoming)}
            {section('ที่ผ่านมา', past.length ? past : rows.filter((e) => !active.includes(e) && !upcoming.includes(e)))}
            {!rows.length ? <div className="card pad center">ยังไม่มีกิจกรรมสาธารณะ</div> : null}
          </>
        )}
      </div>
    </>
  );
}
