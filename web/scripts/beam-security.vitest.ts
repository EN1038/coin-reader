/**
 * Beam webhook signature and charge matching.
 */
import { describe, expect, it } from 'vitest';
import {
  beamChargeMatchesPayment,
  verifyBeamWebhookSignature,
} from '../../api/_lib/beam';

const DOC_SECRET = 'KOFELguf5L1ltuDlkDHGUkPPnQhrgYYijTR4Fqh7APc=';
const DOC_SIGNATURE = '1XzWtJHZ9Y1tmjkA/XZUIn1ZHrUQp1d0Ms0oDQfJBto=';
const DOC_BODY = '{"chargeId":"ch_30GtUweMWec7r2hHIsV5xxQeJKp","merchantId":"m_2sHxsByPwESKYM4nMwdEBdhubPS","referenceId":"order#10001","status":"SUCCEEDED","currency":"THB","amount":3000000,"source":"PAYMENT_LINK","sourceId":"57Iot6c11o","transactionTime":"2025-07-23T10:16:12Z","paymentMethod":{"paymentMethodType":"CARD","card":{"last4":"1111","brand":"VISA"},"cardInstallments":null,"cardNetworkToken":null,"qrPromptPay":null,"alipay":null,"weChatPay":null,"trueMoney":null,"linePay":null,"shopeePay":null,"bangkokBankApp":null,"kPlus":null,"scbEasy":null,"krungsriApp":null},"failureCode":"","customer":{"primaryPhone":{"countryCode":"+66","number":"0958051075"},"email":"","deliveryAddress":{"contactName":"","phone":{"countryCode":"","number":""},"address":{"streetAddress":"","city":"","country":"","postCode":""}}},"createdAt":"2025-07-23T10:15:56.102401Z","updatedAt":"2025-07-23T10:16:17.418991Z"}';

describe('Beam webhook signature', () => {
  it('accepts the signature from Beam docs', async () => {
    process.env.BEAM_WEBHOOK_SECRET = DOC_SECRET;
    await expect(verifyBeamWebhookSignature(DOC_BODY, DOC_SIGNATURE)).resolves.toBe(true);
  });

  it('rejects a changed body', async () => {
    process.env.BEAM_WEBHOOK_SECRET = DOC_SECRET;
    await expect(verifyBeamWebhookSignature(`${DOC_BODY} `, DOC_SIGNATURE)).resolves.toBe(false);
  });
});

describe('QR countdown helpers', () => {
  it('caps deadline at createdAt + 15m even if provider expires_at is 24h', async () => {
    const { effectiveQrDeadlineMs, formatCountdown } = await import('../src/lib/qrExpiry');
    const created = '2026-12-01T06:00:00.000Z';
    const provider24h = '2026-12-02T05:59:00.000Z';
    const deadline = effectiveQrDeadlineMs(provider24h, created);
    expect(deadline).toBe(new Date(created).getTime() + 15 * 60 * 1000);
    expect(formatCountdown(90_000)).toBe('1:30');
    expect(formatCountdown(3_661_000)).toMatch(/^\d{2}:\d{2}:\d{2}$/);
  });
});

describe('top-up maintenance', () => {
  it('does not block new charges while maintenance is off', async () => {
    const { TOPUP_MAINTENANCE } = await import('../src/lib/topupAvailability');
    expect(TOPUP_MAINTENANCE).toBe(false);

    const { default: createCharge } = await import('../../api/beam-create-charge');
    const response = await createCharge(new Request('https://stockcomic.com/api/beam-create-charge', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ payment_id: '22222222-2222-2222-2222-222222222222' }),
    }));
    const body = await response.json() as { error?: string };
    expect(body.error).not.toBe('TOPUP_MAINTENANCE');
  });
});

describe('payment failure copy', () => {
  it('maps known failure codes', async () => {
    const { describePaymentFailure } = await import('../src/lib/errors/translate');
    expect(describePaymentFailure('insufficient_fund')).toMatch(/ไม่พอ.*\(PAY-124\)$/);
    expect(describePaymentFailure('')).toMatch(/PAY-109\)$/);
  });
});

describe('Beam charge matching', () => {
  it('accepts satang amount and matching payment reference', () => {
    expect(beamChargeMatchesPayment(
      { amount: 2000, currency: 'THB', referenceId: 'pay-1' },
      { id: 'pay-1', amount_thb: 20 },
    )).toBe(true);
  });

  it('rejects a different amount', () => {
    expect(beamChargeMatchesPayment(
      { amount: 2100, currency: 'THB', referenceId: 'pay-1' },
      { id: 'pay-1', amount_thb: 20 },
    )).toBe(false);
  });
});
