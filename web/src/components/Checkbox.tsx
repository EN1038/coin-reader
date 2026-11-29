import { IconCheck } from './icons';

type CheckboxProps = {
  checked: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
  id?: string;
  children?: React.ReactNode;
  className?: string;
  'aria-label'?: string;
};

/** Shared consent / multi-select checkbox (not for on/off feature flags — use Switch). */
export function Checkbox({
  checked,
  onChange,
  disabled = false,
  id,
  children,
  className,
  'aria-label': ariaLabel,
}: CheckboxProps) {
  return (
    <label
      className={['ui-check', checked ? 'is-on' : '', disabled ? 'is-disabled' : '', className]
        .filter(Boolean)
        .join(' ')}
    >
      <input
        id={id}
        type="checkbox"
        checked={checked}
        disabled={disabled}
        aria-label={ariaLabel}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span className="ui-check-box" aria-hidden>
        <IconCheck size={12} />
      </span>
      {children ? <span className="ui-check-label">{children}</span> : null}
    </label>
  );
}
