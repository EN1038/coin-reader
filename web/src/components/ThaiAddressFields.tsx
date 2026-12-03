import { useEffect, useMemo, useState } from 'react';
import { Select } from './Select';
import { TextInput } from './TextInput';
import { notifyCode } from '../lib/errors';

/** ที่อยู่แยกช่อง: ที่อยู่ / จังหวัด / อำเภอ-เขต / ตำบล-แขวง / รหัสไปรษณีย์ */
export interface ThaiAddressValue {
  line: string;
  province: string;
  district: string;
  subdistrict: string;
  postcode: string;
}

export const EMPTY_THAI_ADDRESS: ThaiAddressValue = {
  line: '',
  province: '',
  district: '',
  subdistrict: '',
  postcode: '',
};

export function isThaiAddressComplete(v: ThaiAddressValue): boolean {
  return v.line.trim().length >= 3
    && Boolean(v.province && v.district && v.subdistrict)
    && /^\d{5}$/.test(v.postcode);
}

/** [จังหวัด, [[อำเภอ/เขต, [[ตำบล/แขวง, รหัสไปรษณีย์]]]]] — เรียงตามตัวอักษรไทย */
type AddressData = Array<[string, Array<[string, Array<[string, string]>]>]>;

let dataPromise: Promise<AddressData> | null = null;

/** โหลดครั้งเดียวต่อหน้าเว็บ (ไฟล์ static ใน /data/thai-address.json) */
function loadAddressData(): Promise<AddressData> {
  if (!dataPromise) {
    dataPromise = fetch('/data/thai-address.json')
      .then((r) => {
        if (!r.ok) throw new Error(`thai-address ${r.status}`);
        return r.json() as Promise<AddressData>;
      })
      .catch((e) => {
        dataPromise = null;
        throw e;
      });
  }
  return dataPromise;
}

type Props = {
  value: ThaiAddressValue;
  onChange: (next: ThaiAddressValue) => void;
  /** prefix ของ id ช่องกรอก (กันชนกันเมื่อมีหลายฟอร์ม) */
  idPrefix?: string;
  disabled?: boolean;
};

/** ฟอร์มที่อยู่ตามบัตรประชาชน — เลือกจังหวัด → อำเภอ/เขต → ตำบล/แขวง แล้วรหัสไปรษณีย์ขึ้นให้เอง */
export function ThaiAddressFields({ value, onChange, idPrefix = 'addr', disabled = false }: Props) {
  const [data, setData] = useState<AddressData | null>(null);

  useEffect(() => {
    let cancelled = false;
    loadAddressData()
      .then((d) => { if (!cancelled) setData(d); })
      .catch(() => { if (!cancelled) notifyCode('SYS-003'); });
    return () => { cancelled = true; };
  }, []);

  const provinceOptions = useMemo(
    () => (data ?? []).map(([name]) => ({ value: name, label: name })),
    [data],
  );

  const districts = useMemo(
    () => data?.find(([name]) => name === value.province)?.[1] ?? [],
    [data, value.province],
  );
  const districtOptions = useMemo(
    () => districts.map(([name]) => ({ value: name, label: name })),
    [districts],
  );

  const subdistricts = useMemo(
    () => districts.find(([name]) => name === value.district)?.[1] ?? [],
    [districts, value.district],
  );
  const subdistrictOptions = useMemo(
    () => subdistricts.map(([name]) => ({ value: name, label: name })),
    [subdistricts],
  );

  function patch(next: Partial<ThaiAddressValue>) {
    onChange({ ...value, ...next });
  }

  return (
    <div className="thai-address">
      <div className="field">
        <label htmlFor={`${idPrefix}-line`}>ที่อยู่ตามบัตรประชาชน *</label>
        <TextInput
          id={`${idPrefix}-line`}
          value={value.line}
          maxLength={300}
          disabled={disabled}
          placeholder="บ้านเลขที่ หมู่ ซอย ถนน"
          autoComplete="street-address"
          onChange={(e) => patch({ line: e.target.value })}
        />
      </div>
      <div className="thai-address-grid">
        <div className="field">
          <label htmlFor={`${idPrefix}-province`}>จังหวัด *</label>
          <Select
            id={`${idPrefix}-province`}
            searchable
            size="sm"
            value={value.province}
            options={provinceOptions}
            placeholder="เลือกจังหวัด"
            disabled={disabled || !data}
            aria-label="จังหวัด"
            onChange={(province) => patch({ province, district: '', subdistrict: '', postcode: '' })}
          />
        </div>
        <div className="field">
          <label htmlFor={`${idPrefix}-district`}>อำเภอ/เขต *</label>
          <Select
            id={`${idPrefix}-district`}
            searchable
            size="sm"
            value={value.district}
            options={districtOptions}
            placeholder="เลือกอำเภอ"
            disabled={disabled || !value.province}
            aria-label="อำเภอหรือเขต"
            onChange={(district) => patch({ district, subdistrict: '', postcode: '' })}
          />
        </div>
        <div className="field">
          <label htmlFor={`${idPrefix}-subdistrict`}>ตำบล/แขวง *</label>
          <Select
            id={`${idPrefix}-subdistrict`}
            searchable
            size="sm"
            value={value.subdistrict}
            options={subdistrictOptions}
            placeholder="เลือกตำบล"
            disabled={disabled || !value.district}
            aria-label="ตำบลหรือแขวง"
            onChange={(subdistrict) => {
              const zip = subdistricts.find(([name]) => name === subdistrict)?.[1] ?? '';
              patch({ subdistrict, postcode: zip });
            }}
          />
        </div>
        <div className="field">
          <label htmlFor={`${idPrefix}-postcode`}>รหัสไปรษณีย์ *</label>
          <TextInput
            id={`${idPrefix}-postcode`}
            size="sm"
            value={value.postcode}
            readOnly
            disabled={disabled || !value.subdistrict}
            placeholder="รหัสไปรษณีย์"
            aria-label="รหัสไปรษณีย์"
          />
        </div>
      </div>
    </div>
  );
}
