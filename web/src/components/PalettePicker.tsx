import { useTheme } from '../context/ThemeContext';
import { THEME_PALETTES } from '../lib/themePalettes';
import { IconCheck } from './icons';

export function PalettePicker() {
  const { palette, setPalette } = useTheme();

  return (
    <div className="palette-picker" role="radiogroup" aria-label="พาเลตสี">
      {THEME_PALETTES.map((opt) => {
        const on = palette === opt.id;
        return (
          <button
            key={opt.id}
            type="button"
            role="radio"
            aria-checked={on}
            className={`palette-chip${on ? ' on' : ''}`}
            onClick={() => setPalette(opt.id)}
          >
            <span
              className="palette-chip-swatch"
              style={{
                background: `linear-gradient(135deg, ${opt.swatch} 0%, ${opt.soft} 100%)`,
              }}
              aria-hidden
            >
              {on ? <IconCheck size={14} /> : null}
            </span>
            <span className="palette-chip-label">{opt.label}</span>
          </button>
        );
      })}
    </div>
  );
}
