import crypto from 'node:crypto';
import { describe, it, expect } from 'vitest';
import { calculatePartnerMonthlyShare } from '../services/ledger.js';
import { computeGrievanceSla, getSlaStatus, requiresParentalPin } from '../services/compliance.js';
import { verifyCashfreeWebhookSignature } from '../services/cashfree.js';

describe('HYPER STREAM Core Business & Compliance Logic', () => {
  it('calculates partner monthly rev-share & TDS deterministically', () => {
    const res = calculatePartnerMonthlyShare({
      titleAdNetRevenuePaise: 100000, // ₹1,000
      partnerSplitBps: 6000, // 60%
      netSvodPoolPaise: 500000, // ₹5,000
      svodContentShareBps: 5000, // 50% -> ₹2,500 pool
      titleWatchMinutes: 200,
      totalPlatformWatchMinutes: 1000, // 20% of pool -> ₹500
      netTvodCoinRevenuePaise: 50000, // ₹500
      tdsRateBps: 1000, // 10%
    });

    expect(res.avodSharePaise).toBe(60000);
    expect(res.svodPoolSharePaise).toBe(50000);
    expect(res.tvodSharePaise).toBe(30000);
    expect(res.grossPayoutPaise).toBe(140000);
    expect(res.tdsPaise).toBe(14000);
    expect(res.netPayoutPaise).toBe(126000);
  });

  it('enforces IT Rules 2021 parental PIN & 24h/15d grievance SLA', () => {
    expect(requiresParentalPin('U')).toBe(false);
    expect(requiresParentalPin('U/A 7+')).toBe(false);
    expect(requiresParentalPin('U/A 13+')).toBe(true);
    expect(requiresParentalPin('A')).toBe(true);

    const now = new Date('2026-01-01T00:00:00Z');
    const { ackDueAt, resolutionDueAt } = computeGrievanceSla(now);
    expect(ackDueAt.toISOString()).toBe('2026-01-02T00:00:00.000Z');
    expect(resolutionDueAt.toISOString()).toBe('2026-01-16T00:00:00.000Z');

    expect(getSlaStatus(resolutionDueAt, now)).toBe('GREEN');
    expect(getSlaStatus(resolutionDueAt, new Date('2026-01-15T12:00:00Z'))).toBe('AMBER');
    expect(getSlaStatus(resolutionDueAt, new Date('2026-01-17T00:00:00Z'))).toBe('RED');
  });

  it('verifies Cashfree PG v3 HMAC-SHA256 webhook signatures', () => {
    const secret = 'test_webhook_secret';
    const timestamp = '1700000000';
    const rawBody = JSON.stringify({ type: 'SUBSCRIPTION_PAYMENT_SUCCESS' });
    const sig = crypto
      .createHmac('sha256', secret)
      .update(`${timestamp}${rawBody}`)
      .digest('base64');

    expect(verifyCashfreeWebhookSignature(rawBody, timestamp, sig, secret)).toBe(true);
    expect(verifyCashfreeWebhookSignature(rawBody, timestamp, 'invalid_sig', secret)).toBe(false);
  });
});
