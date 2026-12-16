import { IconCheck, IconX } from './icons';
import { evaluatePassword, type PasswordStrength } from '../lib/passwordStrength';

type Props = {
  password: string;
  /** After a failed submit, keep highlighting unmet required rules even if empty. */
  forceShow?: boolean;
  strength?: PasswordStrength;
};

/** Shared password rules meter — unmet required rules turn red with an X once typing starts. */
export function PasswordStrengthMeter({ password, forceShow = false, strength: strengthProp }: Props) {
  const strength = strengthProp ?? evaluatePassword(password);
  const reveal = forceShow || password.length > 0;

  return (
    <div className={`pw-strength pw-strength-${strength.score}`} aria-live="polite">
      <div className="pw-strength-head">
        <span>ระดับความปลอดภัย</span>
        <strong>{strength.label}</strong>
      </div>
      <div className="pw-strength-track" aria-hidden>
        <div className="pw-strength-fill" style={{ width: `${strength.percent}%` }} />
      </div>
      <ul className="pw-strength-checks">
        {strength.checks.map((c) => {
          const state = c.ok ? 'ok' : reveal ? (c.required ? 'bad' : 'soft') : '';
          return (
            <li key={c.id} className={state}>
              {c.ok ? (
                <IconCheck size={14} className="pw-check-ic" />
              ) : reveal && c.required ? (
                <IconX size={14} className="pw-check-ic" />
              ) : (
                <IconCheck size={14} className="pw-check-ic" />
              )}
              <span>{c.label}{!c.required ? ' · แนะนำ' : ''}</span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
