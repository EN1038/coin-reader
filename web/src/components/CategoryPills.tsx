import { categoryLooksAdult, workIsAdult } from '../lib/adultCatalog';

/** Genre/category chips — distinct from muted author/name text. */
export function CategoryPills({
  category,
  rating,
  adult,
  className = '',
}: {
  category?: string | null;
  /** Work rating — when 18+, every pill uses the danger accent. */
  rating?: string | null;
  /** Explicit override; wins over rating/name heuristics. */
  adult?: boolean;
  className?: string;
}) {
  const items = String(category || 'ทั่วไป')
    .split(/[,/|·•\n]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  const list = items.length ? items : ['ทั่วไป'];
  const forceAdult = adult === true || workIsAdult(rating);

  return (
    <span className={`cat-pills${className ? ` ${className}` : ''}`}>
      {list.map((name) => {
        const isAdult = forceAdult || categoryLooksAdult(name);
        return (
          <span
            key={name}
            className={`cat-pill${isAdult ? ' cat-pill--adult' : ''}`}
          >
            {name}
          </span>
        );
      })}
    </span>
  );
}
