import { useState } from 'react';
import { IconEye, IconEyeOff } from './icons';

type Props = Omit<React.InputHTMLAttributes<HTMLInputElement>, 'type'> & {
  id: string;
};

export function PasswordInput({ id, className, ...rest }: Props) {
  const [show, setShow] = useState(false);

  return (
    <div className="pw-input-wrap">
      <input
        id={id}
        type={show ? 'text' : 'password'}
        className={className}
        {...rest}
      />
      <button
        type="button"
        className="pw-toggle"
        aria-label={show ? 'ซ่อนรหัสผ่าน' : 'แสดงรหัสผ่าน'}
        aria-pressed={show}
        onClick={() => setShow((v) => !v)}
      >
        {show ? <IconEyeOff size={20} /> : <IconEye size={20} />}
      </button>
    </div>
  );
}
