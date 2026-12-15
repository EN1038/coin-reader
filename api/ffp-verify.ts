/**
 * Feel Free Pay — URL Verify (merchant enquiry before accepting payment).
 *
 * Dashboard / merchant form:
 *   https://stockcomic.com/api/ffp-verify
 *
 * Spec follows GB Prime Pay-compatible Verify/Enquiry (Feel Free Pay is the same family):
 *   POST JSON or form-data: { referenceNo, amount, gbpReferenceNo | ffpReferenceNo }
 *   Response JSON: { resultCode, referenceNo, gbpReferenceNo?, ffpReferenceNo? }
 *   resultCode 00 = allow payment to continue
 *
 * Modes (env FFP_VERIFY_MODE):
 *   open   — accept when referenceNo present (default; enough to register / get API keys)
 *   refuse — always 11 (kill switch while wiring create/webhook)
 *
 * Real payment matching against gateway_payments lands in a later PR.
 */
export const config = { runtime: 'edge' };

type VerifyBody = {
  referenceNo?: string;
  amount?: string | number;
  gbpReferenceNo?: string;
  ffpReferenceNo?: string;
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

function verifyMode(): 'open' | 'refuse' {
  const raw = (process.env.FFP_VERIFY_MODE || 'open').trim().toLowerCase();
  return raw === 'refuse' ? 'refuse' : 'open';
}

async function readBody(req: Request): Promise<VerifyBody> {
  const ctype = (req.headers.get('content-type') || '').toLowerCase();
  if (ctype.includes('application/json')) {
    try {
      return (await req.json()) as VerifyBody;
    } catch {
      return {};
    }
  }
  if (
    ctype.includes('application/x-www-form-urlencoded')
    || ctype.includes('multipart/form-data')
  ) {
    try {
      const fd = await req.formData();
      const get = (k: string) => {
        const v = fd.get(k);
        return v == null ? undefined : String(v);
      };
      return {
        referenceNo: get('referenceNo'),
        amount: get('amount'),
        gbpReferenceNo: get('gbpReferenceNo'),
        ffpReferenceNo: get('ffpReferenceNo'),
      };
    } catch {
      return {};
    }
  }
  // Some gateways POST raw text; try JSON then querystring.
  const raw = await req.text();
  if (!raw.trim()) return {};
  try {
    return JSON.parse(raw) as VerifyBody;
  } catch {
    /* fall through */
  }
  try {
    const params = new URLSearchParams(raw);
    return {
      referenceNo: params.get('referenceNo') ?? undefined,
      amount: params.get('amount') ?? undefined,
      gbpReferenceNo: params.get('gbpReferenceNo') ?? undefined,
      ffpReferenceNo: params.get('ffpReferenceNo') ?? undefined,
    };
  } catch {
    return {};
  }
}

function decide(body: VerifyBody): {
  resultCode: string;
  referenceNo: string;
  providerRef: string;
} {
  const referenceNo = String(body.referenceNo ?? '').trim();
  const providerRef = String(body.ffpReferenceNo ?? body.gbpReferenceNo ?? '').trim();
  const amountRaw = body.amount;
  const amountOk =
    amountRaw === undefined
    || amountRaw === null
    || amountRaw === ''
    || Number.isFinite(Number(amountRaw));

  if (verifyMode() === 'refuse') {
    return { resultCode: '11', referenceNo: referenceNo || '', providerRef };
  }
  if (!referenceNo) {
    return { resultCode: '11', referenceNo: '', providerRef };
  }
  if (!amountOk) {
    return { resultCode: '14', referenceNo, providerRef };
  }
  // open mode: allow FFP registration / connectivity checks through
  return { resultCode: '00', referenceNo, providerRef };
}

export default async function handler(req: Request): Promise<Response> {
  if (req.method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type',
      },
    });
  }

  if (req.method === 'GET') {
    return json({
      ok: true,
      service: 'ffp-verify',
      mode: verifyMode(),
      url: 'https://stockcomic.com/api/ffp-verify',
      hint: 'Paste this URL into Feel Free Pay «URL Verify». POST enquiry body; responds with resultCode.',
    });
  }

  if (req.method !== 'POST') {
    return json({ resultCode: '99', referenceNo: '', gbpReferenceNo: '' }, 405);
  }

  const body = await readBody(req);
  const { resultCode, referenceNo, providerRef } = decide(body);

  // Log shape only (no secrets) — useful while FFP IT validates the endpoint.
  console.info('[ffp-verify]', {
    resultCode,
    hasReference: Boolean(referenceNo),
    hasProviderRef: Boolean(providerRef),
    hasAmount: body.amount != null && body.amount !== '',
    mode: verifyMode(),
  });

  const out: Record<string, string> = {
    resultCode,
    referenceNo,
  };
  // Echo both field names — GB Prime Pay docs use gbp*; unofficial FFP samples use ffp*.
  if (providerRef) {
    out.gbpReferenceNo = providerRef;
    out.ffpReferenceNo = providerRef;
  } else {
    out.gbpReferenceNo = '';
    out.ffpReferenceNo = '';
  }

  return json(out, 200);
}
