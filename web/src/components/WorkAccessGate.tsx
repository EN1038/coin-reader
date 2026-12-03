import { useEffect, useState } from 'react';
import type { Work } from '../lib/types';
import { isCountryAllowed } from '../lib/access';
import { detectCountryCode } from '../lib/countries';

import { IconGlobe } from './icons';
import { ERRORS } from '../lib/errors';

type GateKind = 'country' | null;

export function useWorkAccessGate(work: Work | null) {
  const [countryCode, setCountryCode] = useState<string | null>(null);
  const [geoReady, setGeoReady] = useState(false);

  useEffect(() => {
    let cancelled = false;
    detectCountryCode()
      .then((code) => {
        if (!cancelled) setCountryCode(code);
      })
      .finally(() => {
        if (!cancelled) setGeoReady(true);
      });
    return () => { cancelled = true; };
  }, []);

  const countryBlocked = Boolean(
    work
    && geoReady
    && !isCountryAllowed(work.country_access_mode, work.country_codes, countryCode),
  );

  const gate: GateKind = countryBlocked ? 'country' : null;
  const canAccess = !gate;

  return { canAccess, gate, countryCode, geoReady };
}

export function WorkAccessGatePanel({ kind }: { kind: Exclude<GateKind, null> }) {
  if (kind === 'country') {
    return (
      <div className="work-access-gate" role="alert">
        <IconGlobe size={22} className="work-access-gate-ic" />
        <h2>ไม่สามารถเข้าถึงเนื้อหานี้ได้</h2>
        <p>{ERRORS['PERM-009'].th}</p>
      </div>
    );
  }
  return null;
}
