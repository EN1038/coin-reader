/**
 * Feel Free Pay URL Verify stub — registration-safe open mode.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

describe('ffp-verify', () => {
  const prev = process.env.FFP_VERIFY_MODE;

  beforeEach(() => {
    process.env.FFP_VERIFY_MODE = 'open';
  });

  afterEach(() => {
    if (prev === undefined) delete process.env.FFP_VERIFY_MODE;
    else process.env.FFP_VERIFY_MODE = prev;
  });

  async function loadHandler() {
    // Fresh module so env mode is read at request time (edge handler reads env each call)
    const mod = await import('../../api/ffp-verify');
    return mod.default;
  }

  it('GET returns pasteable production URL', async () => {
    const handler = await loadHandler();
    const res = await handler(new Request('https://stockcomic.com/api/ffp-verify', { method: 'GET' }));
    expect(res.status).toBe(200);
    const body = await res.json() as { ok: boolean; url: string; service: string };
    expect(body.ok).toBe(true);
    expect(body.service).toBe('ffp-verify');
    expect(body.url).toBe('https://stockcomic.com/api/ffp-verify');
  });

  it('POST JSON with referenceNo returns resultCode 00 in open mode', async () => {
    const handler = await loadHandler();
    const res = await handler(new Request('https://stockcomic.com/api/ffp-verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        referenceNo: '20261215001',
        amount: 49.0,
        ffpReferenceNo: 'ffp_test_1',
      }),
    }));
    expect(res.status).toBe(200);
    const body = await res.json() as {
      resultCode: string;
      referenceNo: string;
      ffpReferenceNo: string;
      gbpReferenceNo: string;
    };
    expect(body.resultCode).toBe('00');
    expect(body.referenceNo).toBe('20261215001');
    expect(body.ffpReferenceNo).toBe('ffp_test_1');
    expect(body.gbpReferenceNo).toBe('ffp_test_1');
  });

  it('POST form-urlencoded without referenceNo returns 11', async () => {
    const handler = await loadHandler();
    const res = await handler(new Request('https://stockcomic.com/api/ffp-verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: 'amount=10.00&gbpReferenceNo=gbp1',
    }));
    const body = await res.json() as { resultCode: string };
    expect(body.resultCode).toBe('11');
  });

  it('refuse mode always returns 11', async () => {
    process.env.FFP_VERIFY_MODE = 'refuse';
    const handler = await loadHandler();
    const res = await handler(new Request('https://stockcomic.com/api/ffp-verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ referenceNo: 'x', amount: 1 }),
    }));
    const body = await res.json() as { resultCode: string };
    expect(body.resultCode).toBe('11');
  });
});
