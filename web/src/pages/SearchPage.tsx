import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Select } from '../components/Select';
import { SeriesCard } from '../components/SeriesCard';
import { SearchInput } from '../components/TextInput';
import { READER_KIND } from '../lib/format';
import { useAdultCatalog } from '../context/AdultCatalogContext';
import { api } from '../lib/supabase';
import type { Category, Work } from '../lib/types';

const STATUS_OPTIONS = [
  { value: '', label: 'ทั้งหมด' },
  { value: 'published', label: 'กำลังดำเนินเรื่อง' },
  { value: 'completed', label: 'จบ' },
];

const SORT_OPTIONS = [
  { value: 'updated', label: 'อัปเดตล่าสุด' },
  { value: 'views', label: 'ยอดวิว' },
  { value: 'rating', label: 'คะแนน' },
  { value: 'new', label: 'มาใหม่' },
];

export function SearchPage() {
  const [sp, setSp] = useSearchParams();
  const { revision: adultRevision } = useAdultCatalog();
  const [works, setWorks] = useState<Work[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const q = sp.get('q') ?? '';
  const category = sp.get('category') ?? '';
  const status = sp.get('status') === 'completed' || sp.get('status') === 'published' ? sp.get('status')! : '';
  const sort = (sp.get('sort') as 'updated' | 'views' | 'rating' | 'new' | null) ?? 'updated';

  const categoryOptions = [
    { value: '', label: 'ทั้งหมด' },
    ...categories.map((c) => ({ value: c.name, label: c.name })),
  ];

  function set(next: Record<string, string>) {
    const params = new URLSearchParams(sp);
    // Drop legacy kind=novel from discover URLs
    params.delete('kind');
    Object.entries(next).forEach(([k, v]) => {
      if (v) params.set(k, v);
      else params.delete(k);
    });
    setSp(params, { replace: true });
  }

  useEffect(() => {
    api.listCategories(true).then(setCategories).catch(() => setCategories([]));
  }, [adultRevision]);

  useEffect(() => {
    const t = window.setTimeout(() => {
      api.listWorks({
        q: q || undefined,
        kind: READER_KIND,
        category: category || undefined,
        status: status === 'published' || status === 'completed' ? status : undefined,
        sort,
      }).then(setWorks).catch(() => setWorks([]));
    }, 120);
    return () => window.clearTimeout(t);
  }, [q, category, status, sort, adultRevision]);

  return (
    <div className="discover">
      <div className="page-head">
        <h1>ค้นพบ</h1>
        <p className="muted">กรองตามหมวด สถานะ แล้วเรียงใหม่</p>
      </div>
      <form className="filter-bar filter-bar-manga" onSubmit={(e) => e.preventDefault()}>
        <div className="filter-search">
          <span>ค้นหา</span>
          <SearchInput
            value={q}
            onChange={(e) => set({ q: e.target.value })}
            onClear={() => set({ q: '' })}
            placeholder="ชื่อเรื่องหรือ Creator"
            aria-label="คำค้น"
          />
        </div>
        <div className="filter-field">
          <span>หมวด</span>
          <Select
            value={category}
            onChange={(v) => set({ category: v })}
            options={categoryOptions}
            aria-label="หมวด"
          />
        </div>
        <div className="filter-field">
          <span>สถานะ</span>
          <Select
            value={status}
            onChange={(v) => set({ status: v })}
            options={STATUS_OPTIONS}
            aria-label="สถานะ"
          />
        </div>
        <div className="filter-field">
          <span>เรียง</span>
          <Select
            value={sort}
            onChange={(v) => set({ sort: v })}
            options={SORT_OPTIONS}
            aria-label="เรียง"
          />
        </div>
      </form>
      <p className="result-count">{works.length} เรื่อง</p>
      {works.length === 0 ? (
        <p className="pad muted">ไม่พบเรื่องที่ตรงกับตัวกรอง</p>
      ) : (
        <div className="cm-grid">
          {works.map((w) => <SeriesCard key={w.id} work={w} />)}
        </div>
      )}
    </div>
  );
}
