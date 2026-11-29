import { useEffect, useId, useRef } from 'react';

type OtpInputProps = {
  length?: number;
  value: string;
  onChange: (next: string) => void;
  disabled?: boolean;
  autoFocus?: boolean;
  'aria-label'?: string;
  id?: string;
  className?: string;
};

function digitsOnly(s: string) {
  return s.replace(/\D/g, '');
}

export function OtpInput({
  length = 4,
  value,
  onChange,
  disabled,
  autoFocus,
  id,
  className,
  'aria-label': ariaLabel = 'รหัส OTP',
}: OtpInputProps) {
  const autoId = useId();
  const rootId = id ?? autoId;
  const refs = useRef<(HTMLInputElement | null)[]>([]);
  const chars = Array.from({ length }, (_, i) => value[i] ?? '');

  useEffect(() => {
    if (!autoFocus || disabled) return;
    const firstEmpty = Math.min(value.length, length - 1);
    refs.current[firstEmpty]?.focus();
  }, [autoFocus, disabled, length]); // eslint-disable-line react-hooks/exhaustive-deps -- focus once on mount

  function setAt(index: number, digit: string) {
    const next = chars.slice();
    next[index] = digit;
    onChange(next.join('').slice(0, length));
  }

  function focusAt(index: number) {
    const el = refs.current[Math.max(0, Math.min(length - 1, index))];
    el?.focus();
    el?.select();
  }

  function handleChange(index: number, raw: string) {
    const digits = digitsOnly(raw);
    if (!digits) {
      setAt(index, '');
      return;
    }
    if (digits.length === 1) {
      setAt(index, digits);
      if (index < length - 1) focusAt(index + 1);
      return;
    }
    // paste / autofill into one box
    const filled = digits.slice(0, length);
    onChange(filled);
    focusAt(Math.min(filled.length, length - 1));
  }

  function handleKeyDown(index: number, e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Backspace') {
      e.preventDefault();
      if (chars[index]) {
        setAt(index, '');
      } else if (index > 0) {
        setAt(index - 1, '');
        focusAt(index - 1);
      }
      return;
    }
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      focusAt(index - 1);
      return;
    }
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      focusAt(index + 1);
      return;
    }
  }

  function handlePaste(e: React.ClipboardEvent<HTMLInputElement>) {
    e.preventDefault();
    const filled = digitsOnly(e.clipboardData.getData('text')).slice(0, length);
    if (!filled) return;
    onChange(filled);
    focusAt(Math.min(filled.length, length - 1));
  }

  return (
    <div
      className={`ui-otp${className ? ` ${className}` : ''}`}
      role="group"
      aria-label={ariaLabel}
    >
      {chars.map((ch, i) => (
        <input
          key={`${rootId}-${i}`}
          ref={(el) => { refs.current[i] = el; }}
          id={i === 0 ? rootId : undefined}
          className="ui-otp-cell"
          type="text"
          inputMode="numeric"
          autoComplete={i === 0 ? 'one-time-code' : 'off'}
          maxLength={length}
          value={ch}
          disabled={disabled}
          aria-label={`${ariaLabel} หลักที่ ${i + 1}`}
          onChange={(e) => handleChange(i, e.target.value)}
          onKeyDown={(e) => handleKeyDown(i, e)}
          onPaste={handlePaste}
          onFocus={(e) => e.currentTarget.select()}
        />
      ))}
    </div>
  );
}
