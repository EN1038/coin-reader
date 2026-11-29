import { forwardRef, useId } from 'react';
import { IconSearch, IconX } from './icons';

type TextInputProps = Omit<React.InputHTMLAttributes<HTMLInputElement>, 'size'> & {
  /** Visual shape */
  variant?: 'field' | 'search' | 'pill';
  /** Compact height for toolbars */
  size?: 'md' | 'sm';
  /** Leading icon — defaults to search for variant="search"|"pill" */
  leadingIcon?: React.ReactNode | false;
  /** Show clear (X) when there is a value */
  clearable?: boolean;
  onClear?: () => void;
  /** Extra class on the outer shell */
  shellClassName?: string;
};

export const TextInput = forwardRef<HTMLInputElement, TextInputProps>(function TextInput(
  {
    variant = 'field',
    size = 'md',
    leadingIcon,
    clearable = false,
    onClear,
    className,
    shellClassName,
    id,
    value,
    defaultValue,
    onChange,
    disabled,
    ...rest
  },
  ref,
) {
  const autoId = useId();
  const inputId = id ?? autoId;
  const isSearchish = variant === 'search' || variant === 'pill';
  const showLeading = leadingIcon !== false && (leadingIcon != null || isSearchish);
  const resolvedLeading = leadingIcon === false
    ? null
    : leadingIcon ?? (isSearchish ? <IconSearch size={size === 'sm' ? 16 : 18} /> : null);

  const hasValue = value != null
    ? String(value).length > 0
    : defaultValue != null && String(defaultValue).length > 0;

  function clear() {
    if (onClear) {
      onClear();
      return;
    }
    if (onChange) {
      const event = {
        target: { value: '' },
        currentTarget: { value: '' },
      } as React.ChangeEvent<HTMLInputElement>;
      onChange(event);
    }
  }

  return (
    <label
      htmlFor={inputId}
      className={[
        'ui-input',
        `ui-input-${variant}`,
        `ui-input-${size}`,
        showLeading ? 'has-leading' : '',
        clearable && hasValue ? 'has-clear' : '',
        disabled ? 'is-disabled' : '',
        shellClassName,
        className,
      ].filter(Boolean).join(' ')}
    >
      {showLeading && resolvedLeading ? (
        <span className="ui-input-leading" aria-hidden>{resolvedLeading}</span>
      ) : null}
      <input
        ref={ref}
        id={inputId}
        className="ui-input-control"
        value={value}
        defaultValue={defaultValue}
        onChange={onChange}
        disabled={disabled}
        {...rest}
      />
      {clearable && hasValue && !disabled ? (
        <button
          type="button"
          className="ui-input-clear"
          aria-label="ล้างข้อความ"
          onClick={clear}
        >
          <IconX size={14} />
        </button>
      ) : null}
    </label>
  );
});

/** Shortcut for search fields across the app */
export function SearchInput(props: Omit<TextInputProps, 'variant'> & { variant?: 'search' | 'pill' }) {
  const { variant = 'search', clearable = true, ...rest } = props;
  return <TextInput variant={variant} clearable={clearable} {...rest} />;
}

type TextAreaProps = React.TextareaHTMLAttributes<HTMLTextAreaElement> & {
  size?: 'md' | 'sm';
  shellClassName?: string;
};

/** Multi-line field matching TextInput chrome */
export const TextArea = forwardRef<HTMLTextAreaElement, TextAreaProps>(function TextArea(
  {
    size = 'md',
    className,
    shellClassName,
    id,
    disabled,
    rows = 4,
    ...rest
  },
  ref,
) {
  const autoId = useId();
  const inputId = id ?? autoId;
  return (
    <label
      htmlFor={inputId}
      className={[
        'ui-input',
        'ui-input-area',
        `ui-input-${size}`,
        disabled ? 'is-disabled' : '',
        shellClassName,
        className,
      ].filter(Boolean).join(' ')}
    >
      <textarea
        ref={ref}
        id={inputId}
        className="ui-input-control"
        disabled={disabled}
        rows={rows}
        {...rest}
      />
    </label>
  );
});
