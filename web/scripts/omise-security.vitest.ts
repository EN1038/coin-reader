/**
 * Omise PromptPay security: webhook/sync idempotency, signature, RPC revoke.
 */
import { createHmac } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';

const root = join(dirname(fileURLToPath(import.meta.url)), '../..');

const WH_SECRET_RAW = 'omise_test_webhook_secret_key!!';
const WH_SECRET_B64 = Buffer.from(WH_SECRET_RAW, 'utf8').toString('base64');

process.env.OMISE_SECRET_KEY = 'skey_test_security';
process.env.OMISE_PUBLIC_KEY = 'pkey_test_security';
process.env.OMISE_ENABLED = '1';
process.env.OMISE_WEBHOOK_SECRET = WH_SECRET_B64;
process.env.SUPABASE_URL = 'https://example.supabase.co';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'service_role_test_key';
process.env.SUPABASE_ANON_KEY = 'anon_test_key';

type FetchCall = { url: string; method: string; body: string };

type MockState = {
  chargeStatus: string;
  chargePaid: boolean;
  amount: number;
  paymentStatus: 'pending' | 'successful';
  completeCalls: number;
  creditCalls: FetchCall[];
};

function installFetchMock(state: MockState) {
  const userId = '11111111-1111-1111-1111-111111111111';
  const paymentId = '22222222-2222-2222-2222-222222222222';
  const chargeId = 'chrg_test_security_001';

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = (init?.method || 'GET').toUpperCase();
    const body = typeof init?.body === 'string' ? init.body : '';

    if (url.includes('api.omise.co/charges/')) {
      return new Response(
        JSON.stringify({
          id: chargeId,
          object: 'charge',
          amount: state.amount,
          currency: 'thb',
          status: state.chargeStatus,
          paid: state.chargePaid,
          source: { type: 'promptpay' },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }

    if (url.includes('/auth/v1/user')) {
      return new Response(JSON.stringify({ id: userId }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    if (url.includes('/rest/v1/gateway_payments')) {
      return new Response(
        JSON.stringify([
          {
            id: paymentId,
            user_id: userId,
            status: state.paymentStatus,
            amount_thb: 20,
            currency: 'THB',
            provider_charge_id: chargeId,
            coins: 20,
            bonus_coins: 0,
          },
        ]),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }

    if (url.includes('/rest/v1/rpc/omise_get_my_payment')) {
      return new Response(
        JSON.stringify({
          id: paymentId,
          user_id: userId,
          status: state.paymentStatus,
          amount_thb: 20,
          currency: 'THB',
          provider_charge_id: chargeId,
          coins: 20,
          bonus_coins: 0,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }

    if (url.includes('/rest/v1/rpc/omise_complete_topup')) {
      state.completeCalls += 1;
      state.creditCalls.push({ url, method, body });
      const replayed = state.paymentStatus === 'successful' || state.completeCalls > 1;
      if (!replayed) state.paymentStatus = 'successful';
      return new Response(
        JSON.stringify({
          payment_id: paymentId,
          status: 'successful',
          replayed,
          balance: 100,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }

    if (url.includes('/rest/v1/rpc/omise_complete_my_topup')) {
      return new Response(
        JSON.stringify({
          code: '42501',
          message: 'permission denied for function omise_complete_my_topup',
        }),
        { status: 401, headers: { 'Content-Type': 'application/json' } },
      );
    }

    if (url.includes('/rest/v1/rpc/omise_mark_topup_failed')) {
      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    return new Response(JSON.stringify({ error: `UNMOCKED:${url}` }), { status: 500 });
  }) as typeof fetch;

  return { userId, paymentId, chargeId };
}

async function signWebhook(rawBody: string, ts: number): Promise<string> {
  const mac = createHmac('sha256', Buffer.from(WH_SECRET_RAW, 'utf8'));
  mac.update(`${ts}.${rawBody}`);
  return mac.digest('base64');
}

describe('QR countdown helpers', () => {
  it('caps deadline at createdAt + 15m even if Omise expires_at is 24h', async () => {
    const { effectiveQrDeadlineMs, formatCountdown } = await import('../src/lib/omiseQrExpiry');
    const created = '2026-12-01T06:00:00.000Z';
    const omise24h = '2026-12-02T05:59:00.000Z';
    const deadline = effectiveQrDeadlineMs(omise24h, created);
    expect(deadline).toBe(new Date(created).getTime() + 15 * 60 * 1000);
    expect(formatCountdown(90_000)).toBe('1:30');
    expect(formatCountdown(3_661_000)).toMatch(/^\d{2}:\d{2}:\d{2}$/);
  });
});

describe('top-up maintenance', () => {
  it('blocks new charges before any provider or database request', async () => {
    const { default: createCharge } = await import('../../api/omise-create-charge');
    const originalFetch = globalThis.fetch;
    let calls = 0;
    globalThis.fetch = async () => {
      calls++;
      throw new Error('Maintenance must not call an upstream service');
    };
    try {
      const response = await createCharge(new Request('https://stockcomic.com/api/omise-create-charge', {
        method: 'POST',
        body: JSON.stringify({ payment_id: '22222222-2222-2222-2222-222222222222' }),
      }));
      expect(response.status).toBe(503);
      expect(await response.json()).toMatchObject({ error: 'TOPUP_MAINTENANCE' });
      expect(calls).toBe(0);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});

describe('Omise helpers', () => {
  let isOmiseChargeSuccessful: typeof import('../../api/_lib/omise').isOmiseChargeSuccessful;
  let chargeMatchesGatewayPayment: typeof import('../../api/_lib/omise').chargeMatchesGatewayPayment;
  let describeOmiseFailure: typeof import('../src/lib/errors/translate').describeOmiseFailure;
  let verifyOmiseWebhookSignature: typeof import('../../api/_lib/omise').verifyOmiseWebhookSignature;

  beforeAll(async () => {
    const omise = await import('../../api/_lib/omise');
    isOmiseChargeSuccessful = omise.isOmiseChargeSuccessful;
    chargeMatchesGatewayPayment = omise.chargeMatchesGatewayPayment;
    describeOmiseFailure = (await import('../src/lib/errors/translate')).describeOmiseFailure;
    verifyOmiseWebhookSignature = omise.verifyOmiseWebhookSignature;
  });

  it('requires successful AND paid', () => {
    expect(isOmiseChargeSuccessful({ status: 'successful', paid: true })).toBe(true);
    expect(isOmiseChargeSuccessful({ status: 'successful', paid: false })).toBe(false);
    expect(isOmiseChargeSuccessful({ status: 'pending', paid: true })).toBe(false);
  });

  it('matches amount/currency against gateway_payments', () => {
    expect(
      chargeMatchesGatewayPayment(
        { amount: 2000, currency: 'thb' },
        { amount_thb: 20, currency: 'THB' },
      ),
    ).toBe(true);
    expect(
      chargeMatchesGatewayPayment(
        { amount: 1999, currency: 'THB' },
        { amount_thb: 20, currency: 'THB' },
      ),
    ).toBe(false);
  });

  it('maps Omise failure codes to Thai', () => {
    expect(describeOmiseFailure('insufficient_fund')).toMatch(/ไม่พอ.*\(PAY-124\)$/);
    expect(describeOmiseFailure('')).toMatch(/PAY-109\)$/);
  });

  it('verifies webhook signatures', async () => {
    const body = '{"id":"evnt_test","key":"charge.complete"}';
    const ts = Math.floor(Date.now() / 1000);
    const sig = await signWebhook(body, ts);
    expect(await verifyOmiseWebhookSignature(body, sig, String(ts))).toBe(true);
    expect(await verifyOmiseWebhookSignature(body, 'bad-sig', String(ts))).toBe(false);
  });
});

describe('migration 0110', () => {
  it('revokes omise_complete_my_topup from authenticated', () => {
    const mig = readFileSync(
      join(root, 'backend/migrations/0110_revoke_omise_complete_my_topup.sql'),
      'utf8',
    );
    expect(mig).toMatch(/revoke all on function public\.omise_complete_my_topup/i);
    expect(mig).toMatch(/from public,\s*anon,\s*authenticated/i);
    expect(mig).toMatch(/grant execute[\s\S]*to service_role/i);
  });
});

describe('omise-webhook', () => {
  it('credits once for signed webhook sent twice (second replayed:true)', async () => {
    const webhook = (await import('../../api/omise-webhook')).default;
    const state: MockState = {
      chargeStatus: 'successful',
      chargePaid: true,
      amount: 2000,
      paymentStatus: 'pending',
      completeCalls: 0,
      creditCalls: [],
    };
    const ids = installFetchMock(state);
    const eventBody = JSON.stringify({
      id: 'evnt_test_1',
      key: 'charge.complete',
      data: { id: ids.chargeId },
    });
    const ts = Math.floor(Date.now() / 1000);
    const sig = await signWebhook(eventBody, ts);

    const makeReq = () =>
      new Request('https://stockcomic.com/api/omise-webhook', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Omise-Signature': sig,
          'Omise-Signature-Timestamp': String(ts),
        },
        body: eventBody,
      });

    const res1 = await webhook(makeReq());
    const j1 = (await res1.json()) as { ok: boolean; result?: { replayed?: boolean } };
    expect(res1.status).toBe(200);
    expect(j1.ok).toBe(true);
    expect(state.completeCalls).toBe(1);
    expect(j1.result?.replayed).not.toBe(true);

    const res2 = await webhook(makeReq());
    const j2 = (await res2.json()) as { ok: boolean; result?: { replayed?: boolean } };
    expect(res2.status).toBe(200);
    expect(j2.ok).toBe(true);
    expect(state.completeCalls).toBe(2);
    expect(j2.result?.replayed).toBe(true);
  });

  it('rejects bad signature with 401 and no credit', async () => {
    const webhook = (await import('../../api/omise-webhook')).default;
    const state: MockState = {
      chargeStatus: 'successful',
      chargePaid: true,
      amount: 2000,
      paymentStatus: 'pending',
      completeCalls: 0,
      creditCalls: [],
    };
    installFetchMock(state);
    const eventBody = JSON.stringify({
      id: 'evnt_bad',
      key: 'charge.complete',
      data: { id: 'chrg_test_security_001' },
    });
    const res = await webhook(
      new Request('https://stockcomic.com/api/omise-webhook', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Omise-Signature': 'totally-invalid',
          'Omise-Signature-Timestamp': String(Math.floor(Date.now() / 1000)),
        },
        body: eventBody,
      }),
    );
    const body = (await res.json()) as { ok: boolean; error?: string };
    expect(res.status).toBe(401);
    expect(body.error).toBe('INVALID_SIGNATURE');
    expect(state.completeCalls).toBe(0);
  });
});

describe('omise-sync-payment', () => {
  it('credits once when called twice on a paid charge', async () => {
    const syncPayment = (await import('../../api/omise-sync-payment')).default;
    const state: MockState = {
      chargeStatus: 'successful',
      chargePaid: true,
      amount: 2000,
      paymentStatus: 'pending',
      completeCalls: 0,
      creditCalls: [],
    };
    const ids = installFetchMock(state);
    const makeSync = () =>
      syncPayment(
        new Request('https://stockcomic.com/api/omise-sync-payment', {
          method: 'POST',
          headers: {
            Authorization: 'Bearer user.jwt.token',
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ payment_id: ids.paymentId }),
        }),
      );

    const r1 = await makeSync();
    const b1 = (await r1.json()) as { ok: boolean; status?: string };
    expect(r1.status).toBe(200);
    expect(b1.ok).toBe(true);
    expect(b1.status).toBe('successful');
    expect(state.completeCalls).toBe(1);

    const r2 = await makeSync();
    const b2 = (await r2.json()) as { ok: boolean; replayed?: boolean };
    expect(r2.status).toBe(200);
    expect(b2.ok).toBe(true);
    expect(b2.replayed).toBe(true);
    expect(state.completeCalls).toBe(1);
  });
});

describe('omise_complete_my_topup ACL', () => {
  it('authenticated call is permission denied (42501)', async () => {
    const { supabaseRpc } = await import('../../api/_lib/supabaseAdmin');
    installFetchMock({
      chargeStatus: 'successful',
      chargePaid: true,
      amount: 2000,
      paymentStatus: 'pending',
      completeCalls: 0,
      creditCalls: [],
    });
    const denied = await supabaseRpc(
      'omise_complete_my_topup',
      {
        p_payment_id: '22222222-2222-2222-2222-222222222222',
        p_event_id: 'client-attempt',
        p_amount_satang: 2000,
        p_currency: 'THB',
      },
      { userJwt: 'user.jwt.token', service: false },
    );
    expect(denied.error).toBeTruthy();
    const blob = `${denied.error} ${JSON.stringify(denied.data)}`;
    expect(blob).toMatch(/42501|permission denied/i);
  });
});
