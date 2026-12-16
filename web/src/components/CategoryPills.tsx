import { categoryLooksAdult } from '../lib/adultCatalog';

/** Genre/category chips — distinct from muted author/name text. */
export function CategoryPills({
  category,
  className = '',
}: {
  category?: string | null;
  className?: string;
}) {
  const items = String(category || 'ทั่วไป')
    .split(/[,/|·•\n]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  const list = items.length ? items : ['ทั่วไป'];

  return (
    <span className={`cat-pills${className ? ` ${className}` : ''}`}>
      {list.map((name) => (
        <span
          key={name}
          className={`cat-pill${categoryLooksAdult(name) ? ' cat-pill--adult' : ''}`}
        >
          {name}
        </span>
      ))}
    </span>
  );
}
