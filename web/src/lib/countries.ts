export type CountryItem = { code: string; name: string };

/** ISO 3166-1 alpha-2 list used by work country access controls. */
export const COUNTRIES: CountryItem[] = [
  { code: 'AD', name: 'Andorra' },
  { code: 'AE', name: 'United Arab Emirates' },
  { code: 'AF', name: 'Afghanistan' },
  { code: 'AG', name: 'Antigua and Barbuda' },
  { code: 'AI', name: 'Anguilla' },
  { code: 'AL', name: 'Albania' },
  { code: 'AM', name: 'Armenia' },
  { code: 'AO', name: 'Angola' },
  { code: 'AR', name: 'Argentina' },
  { code: 'AT', name: 'Austria' },
  { code: 'AU', name: 'Australia' },
  { code: 'AW', name: 'Aruba' },
  { code: 'AZ', name: 'Azerbaijan' },
  { code: 'BA', name: 'Bosnia and Herzegovina' },
  { code: 'BB', name: 'Barbados' },
  { code: 'BD', name: 'Bangladesh' },
  { code: 'BE', name: 'Belgium' },
  { code: 'BG', name: 'Bulgaria' },
  { code: 'BH', name: 'Bahrain' },
  { code: 'BN', name: 'Brunei' },
  { code: 'BR', name: 'Brazil' },
  { code: 'BT', name: 'Bhutan' },
  { code: 'CA', name: 'Canada' },
  { code: 'CH', name: 'Switzerland' },
  { code: 'CL', name: 'Chile' },
  { code: 'CN', name: 'China' },
  { code: 'CO', name: 'Colombia' },
  { code: 'CR', name: 'Costa Rica' },
  { code: 'CZ', name: 'Czechia' },
  { code: 'DE', name: 'Germany' },
  { code: 'DK', name: 'Denmark' },
  { code: 'EG', name: 'Egypt' },
  { code: 'ES', name: 'Spain' },
  { code: 'FI', name: 'Finland' },
  { code: 'FR', name: 'France' },
  { code: 'GB', name: 'United Kingdom' },
  { code: 'GR', name: 'Greece' },
  { code: 'HK', name: 'Hong Kong' },
  { code: 'HU', name: 'Hungary' },
  { code: 'ID', name: 'Indonesia' },
  { code: 'IE', name: 'Ireland' },
  { code: 'IL', name: 'Israel' },
  { code: 'IN', name: 'India' },
  { code: 'IT', name: 'Italy' },
  { code: 'JP', name: 'Japan' },
  { code: 'KH', name: 'Cambodia' },
  { code: 'KR', name: 'South Korea' },
  { code: 'KW', name: 'Kuwait' },
  { code: 'LA', name: 'Laos' },
  { code: 'LK', name: 'Sri Lanka' },
  { code: 'MM', name: 'Myanmar' },
  { code: 'MN', name: 'Mongolia' },
  { code: 'MO', name: 'Macao' },
  { code: 'MX', name: 'Mexico' },
  { code: 'MY', name: 'Malaysia' },
  { code: 'NL', name: 'Netherlands' },
  { code: 'NO', name: 'Norway' },
  { code: 'NP', name: 'Nepal' },
  { code: 'NZ', name: 'New Zealand' },
  { code: 'PH', name: 'Philippines' },
  { code: 'PL', name: 'Poland' },
  { code: 'PT', name: 'Portugal' },
  { code: 'QA', name: 'Qatar' },
  { code: 'RO', name: 'Romania' },
  { code: 'RU', name: 'Russia' },
  { code: 'SA', name: 'Saudi Arabia' },
  { code: 'SE', name: 'Sweden' },
  { code: 'SG', name: 'Singapore' },
  { code: 'TH', name: 'Thailand' },
  { code: 'TR', name: 'Turkey' },
  { code: 'TW', name: 'Taiwan' },
  { code: 'UA', name: 'Ukraine' },
  { code: 'US', name: 'United States' },
  { code: 'VN', name: 'Vietnam' },
  { code: 'ZA', name: 'South Africa' },
];

export function countryFlagUrl(code: string) {
  return `https://flagcdn.com/w40/${code.toLowerCase()}.png`;
}

const COUNTRY_CACHE_KEY = 'sc-country-v1';
const COUNTRY_CACHE_TTL_MS = 6 * 60 * 60 * 1000;
let countryMemory: { code: string | null; at: number } | null = null;
let countryInflight: Promise<string | null> | null = null;

function readCountryCache(): string | null | undefined {
  if (countryMemory && Date.now() - countryMemory.at < COUNTRY_CACHE_TTL_MS) {
    return countryMemory.code;
  }
  try {
    const raw = sessionStorage.getItem(COUNTRY_CACHE_KEY);
    if (!raw) return undefined;
    const parsed = JSON.parse(raw) as { code: string | null; at: number };
    if (Date.now() - parsed.at < COUNTRY_CACHE_TTL_MS) {
      countryMemory = parsed;
      return parsed.code;
    }
  } catch {
    /* ignore */
  }
  return undefined;
}

function writeCountryCache(code: string | null) {
  countryMemory = { code, at: Date.now() };
  try {
    sessionStorage.setItem(COUNTRY_CACHE_KEY, JSON.stringify(countryMemory));
  } catch {
    /* ignore */
  }
}

export async function detectCountryCode(): Promise<string | null> {
  const cached = readCountryCache();
  if (cached !== undefined) return cached;
  if (countryInflight) return countryInflight;

  countryInflight = (async () => {
    let code: string | null = null;
    try {
      const res = await fetch('https://ipwho.is/', { signal: AbortSignal.timeout(4000) });
      if (res.ok) {
        const data = (await res.json()) as { success?: boolean; country_code?: string };
        if (data.success !== false && data.country_code) {
          code = String(data.country_code).toUpperCase();
        }
      }
    } catch {
      /* fall through */
    }
    if (!code) {
      try {
        const res = await fetch('https://ipapi.co/country_code/', { signal: AbortSignal.timeout(4000) });
        if (res.ok) {
          const text = (await res.text()).trim().toUpperCase();
          if (/^[A-Z]{2}$/.test(text)) code = text;
        }
      } catch {
        /* ignore */
      }
    }
    writeCountryCache(code);
    return code;
  })();

  try {
    return await countryInflight;
  } finally {
    countryInflight = null;
  }
}
