type ColorInputProps = {
  value: string;
  onChange: (hex: string) => void;
  disabled?: boolean;
  'aria-label'?: string;
  className?: string;
};

/** เลือกสี (#rrggbb) — ช่องเลือกสีของเบราว์เซอร์ + แสดงรหัสสี */
export function ColorInput({ value, onChange, disabled = false, 'aria-label': ariaLabel, className }: ColorInputProps) {
  return (
    <label className={['ui-color', disabled ? 'is-disabled' : '', className].filter(Boolean).join(' ')}>
      <input
        type="color"
        value={/^#[0-9a-fA-F]{6}$/.test(value) ? value : '#000000'}
        disabled={disabled}
        aria-label={ariaLabel}
        onChange={(e) => onChange(e.target.value)}
      />
      <span className="ui-color-hex">{value.toLowerCase()}</span>
    </label>
  );
}
