import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Topbar } from '../../components/Topbar';
import { SearchInput } from '../../components/TextInput';
import { toast } from '../../components/Toast';
import { errMessage } from '../../context/AppContext';
import type { CollectionItem } from '../../lib/types';
import { api } from '../../lib/supabase';

export function DiscoverCollectionPage() {
  const [q, setQ] = useState('');
  const [rows, setRows] = useState<CollectionItem[]>([]);
  const [loading, setLoading] = useState(true);

  async function load(query = q) {
    const list = api.collectionListDiscoverable;
    if (!list) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      setRows(await list({ q: query || undefined }));
    } catch (err) {
      toast.error(errMessage(err));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load('');
  }, []);

  return (
    <>
      <Topbar title="Discover Collection" back="/me/collection" showCoin={false} />
      <div className="pad collection-page">
        <div className="collection-toolbar card">
          <SearchInput
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void load(q);
            }}
            placeholder="ค้นหาของสะสมที่เปิดเผย..."
          />
          <button type="button" className="btn btn-primary" onClick={() => void load(q)}>ค้นหา</button>
          <Link to="/me/collection" className="btn btn-ghost">ของที่ฉันมี</Link>
        </div>
        <div className="card pad muted">
          แสดงเฉพาะของที่เปิดเผยต่อสาธารณะ — รวม Creator Fan Rewards ที่อนุมัติแล้ว · ไม่แสดง Draft / Pending Review
        </div>
        {loading ? (
          <div className="card pad muted">กำลังโหลด...</div>
        ) : rows.length === 0 ? (
          <div className="card pad center">ยังไม่มีรายการสาธารณะ</div>
        ) : (
          <div className="collection-grid">
            {rows.map((row) => (
              <article key={String(row.id)} className="collection-card">
                <div className="collection-card-body">
                  <div className="collection-card-head">
                    <strong>{String(row.name)}</strong>
                    <span className={`collection-rarity rarity-${String(row.rarity)}`}>{String(row.rarity)}</span>
                  </div>
                  <div className="muted" style={{ fontSize: 13 }}>{String(row.description || '')}</div>
                  <div className="collection-meta-row">
                    <span>{String(row.item_type)}</span>
                    {row.is_limited ? <span className="collection-limited">Limited</span> : null}
                  </div>
                </div>
              </article>
            ))}
          </div>
        )}
      </div>
    </>
  );
}
