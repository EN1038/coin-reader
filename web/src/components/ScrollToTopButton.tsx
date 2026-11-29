import { IconChevronUp } from './icons';

export function ScrollToTopButton({ visible }: { visible: boolean }) {
  if (!visible) return null;

  return (
    <button
      type="button"
      className="scroll-top-btn"
      aria-label="กลับขึ้นบนสุด"
      onClick={() => {
        const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        window.scrollTo({ top: 0, behavior: reduce ? 'auto' : 'smooth' });
      }}
    >
      <IconChevronUp size={22} />
    </button>
  );
}
