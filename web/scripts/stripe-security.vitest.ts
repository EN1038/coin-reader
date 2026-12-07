import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';

process.env.STRIPE_SECRET_KEY = 'sk_test_security';
process.env.STRIPE_PUBLISHABLE_KEY = 'pk_test_security';
process.env.STRIPE_WEBHOOK_SECRET = 'whsec_test_security';

describe('Stripe PromptPay security helpers', () => {
  it('verifies Stripe signatures and rejects modified payloads', async () => {
    const { verifyStripeSignature } = await import('../../api/_lib/stripe');
    const timestamp = Math.floor(Date.now() / 1000);
    const raw = JSON.stringify({ id: 'evt_test', type: 'payment_intent.succeeded' });
    const signature = createHmac('sha256', process.env.STRIPE_WEBHOOK_SECRET!)
      .update(`${timestamp}.${raw}`).digest('hex');
    expect(await verifyStripeSignature(raw, `t=${timestamp},v1=${signature}`)).toBe(true);
    expect(await verifyStripeSignature(`${raw} `, `t=${timestamp},v1=${signature}`)).toBe(false);
  });

  it('rejects stale or invalid signatures', async () => {
    const { verifyStripeSignature } = await import('../../api/_lib/stripe');
    const oldTimestamp = Math.floor(Date.now() / 1000) - 600;
    expect(await verifyStripeSignature('{}', `t=${oldTimestamp},v1=${'0'.repeat(64)}`)).toBe(false);
    expect(await verifyStripeSignature('{}', 't=not-a-time,v1=invalid')).toBe(false);
  });

  it('matches payment intent id, amount, currency, and payment metadata', async () => {
    const { stripeIntentMatchesPayment } = await import('../../api/_lib/stripe');
    const intent = {
      id: 'pi_test_security', object: 'payment_intent' as const, amount: 2000, currency: 'thb', status: 'succeeded',
      metadata: { payment_id: 'payment-1', user_id: 'user-1' },
    };
    const row = { id: 'payment-1', user_id: 'user-1', provider_charge_id: intent.id, amount_thb: 20 };
    expect(stripeIntentMatchesPayment(intent, row)).toBe(true);
    expect(stripeIntentMatchesPayment({ ...intent, amount: 1999 }, row)).toBe(false);
    expect(stripeIntentMatchesPayment({ ...intent, metadata: { ...intent.metadata, user_id: 'other' } }, row)).toBe(false);
  });
});

