import { useEffect, useMemo, useRef, useState } from 'react';
import { Select } from './Select';
import {
  ageFromBirthDate,
  bangkokYmd,
  daysInMonth,
  isAdultFromBirthDate,
  toBirthIso,
  validateSignupBirthDate,
} from '../lib/age';
import { ERRORS, type ErrorCode } from '../lib/errors/codes';

const MONTHS = [
  { value: '1', label: 'มกราคม' },
  { value: '2', label: 'กุมภาพันธ์' },
  { value: '3', label: 'มีนาคม' },
  { value: '4', label: 'เมษายน' },
  { value: '5', label: 'พฤษภาคม' },
  { value: '6', label: 'มิถุนายน' },
  { value: '7', label: 'กรกฎาคม' },
  { value: '8', label: 'สิงหาคม' },
  { value: '9', label: 'กันยายน' },
  { value: '10', label: 'ตุลาคม' },
  { value: '11', label: 'พฤศจิกายน' },
  { value: '12', label: 'ธันวาคม' },
];

export interface BirthDateValue {
  /** YYYY-MM-DD หรือ '' ถ้ากรอกไม่ครบ */
  iso: string;
  /** กรอกครบและผ่านกติกาอายุ */
  ok: boolean;
  /** รหัสใน catalog ถ้าวันเกิดไม่ถูกต้อง */
  error: ErrorCode | null;
  isAdult: boolean;
}

/** วัน เดือน ปีเกิด (ใช้ร่วมกันตอนสมัครและตอนเติมข้อมูลหลังสมัครด้วย LINE) */
export function BirthDateField({
  onChange,
  initialIso,
}: {
  onChange: (v: BirthDateValue) => void;
  /** YYYY-MM-DD เริ่มต้น (อ่านครั้งเดียวตอนแสดงผลครั้งแรก) */
  initialIso?: string | null;
}) {
  const initial = /^(\d{4})-(\d{2})-(\d{2})/.exec(initialIso ?? '');
  const [birthDay, setBirthDay] = useState(initial ? String(Number(initial[3])) : '');
  const [birthMonth, setBirthMonth] = useState(initial ? String(Number(initial[2])) : '');
  const [birthYear, setBirthYear] = useState(initial ? initial[1]! : '');

  const yearOpts = useMemo(() => {
    const { y } = bangkokYmd();
    const out: { value: string; label: string }[] = [];
    for (let yr = y; yr >= y - 120; yr -= 1) {
      out.push({ value: String(yr), label: String(yr) });
    }
    return out;
  }, []);

  const dayOpts = useMemo(() => {
    const y = Number(birthYear) || bangkokYmd().y;
    const m = Number(birthMonth) || 1;
    const dim = daysInMonth(y, m);
    return Array.from({ length: dim }, (_, i) => {
      const d = i + 1;
      return { value: String(d), label: String(d) };
    });
  }, [birthYear, birthMonth]);

  const birthIso = useMemo(() => {
    if (!birthDay || !birthMonth || !birthYear) return '';
    return toBirthIso(Number(birthYear), Number(birthMonth), Number(birthDay));
  }, [birthDay, birthMonth, birthYear]);

  const birthError: ErrorCode | null = birthIso ? validateSignupBirthDate(birthIso) : null;
  const age = birthIso && !birthError ? ageFromBirthDate(birthIso) : null;
  const isAdult = birthIso ? isAdultFromBirthDate(birthIso) : false;
  const birthComplete = Boolean(birthDay && birthMonth && birthYear);
  const birthOk = birthComplete && !birthError;

  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  useEffect(() => {
    onChangeRef.current({ iso: birthIso, ok: birthOk, error: birthError, isAdult });
  }, [birthIso, birthOk, birthError, isAdult]);

  function onMonthOrYearChange(nextMonth: string, nextYear: string) {
    setBirthMonth(nextMonth);
    setBirthYear(nextYear);
    if (!birthDay) return;
    const dim = daysInMonth(Number(nextYear) || bangkokYmd().y, Number(nextMonth) || 1);
    if (Number(birthDay) > dim) setBirthDay(String(dim));
  }

  return (
    <div className="field">
      <span id="birth-label">วัน เดือน ปีเกิด *</span>
      <div
        className="signup-birth-row"
        role="group"
        aria-labelledby="birth-label"
        style={{ display: 'grid', gridTemplateColumns: 'minmax(72px,0.7fr) minmax(120px,1.2fr) minmax(96px,1fr)', gap: 8 }}
      >
        <Select
          value={birthDay}
          options={[{ value: '', label: 'วัน' }, ...dayOpts]}
          onChange={setBirthDay}
          size="sm"
          aria-label="วันเกิด"
          placeholder="วัน"
        />
        <Select
          value={birthMonth}
          options={[{ value: '', label: 'เดือน' }, ...MONTHS]}
          onChange={(m) => onMonthOrYearChange(m, birthYear)}
          size="sm"
          aria-label="เดือนเกิด"
          placeholder="เดือน"
        />
        <Select
          value={birthYear}
          options={[{ value: '', label: 'ปี' }, ...yearOpts]}
          onChange={(y) => onMonthOrYearChange(birthMonth, y)}
          size="sm"
          aria-label="ปีเกิด"
          placeholder="ปี"
        />
      </div>
      <p id="age-note" className="field-hint muted" style={{ marginTop: 6 }}>
        หากอายุต่ำกว่า 18 ปี จะมองไม่เห็นคอนเทนต์ 18+
      </p>
      {birthComplete && birthError && (
        <p className="field-hint danger">{ERRORS[birthError].th}</p>
      )}
      {birthOk && age != null && !isAdult && (
        <p className="field-hint muted">
          อายุประมาณ {age} ปี · บัญชีนี้จะเห็นเฉพาะคอนเทนต์ทั่วไป (ไม่รวม 18+)
        </p>
      )}
      {birthOk && isAdult && age != null && (
        <p className="field-hint muted">อายุประมาณ {age} ปี · เข้าคอนเทนต์ 18+ ได้</p>
      )}
    </div>
  );
}
