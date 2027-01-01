import crypto from 'node:crypto';
import { withTransaction } from '@hyper-stream/db';
import { postDoubleEntryTransfer } from './ledger.js';

export function verifyCashfreeWebhookSignature(
  rawBody: string,
  timestamp: string,
  signature: string,
  secret: string
): boolean {
  if (!rawBody || !timestamp || !signature || !secret) return false;
  const payload = `${timestamp}${rawBody}`;
  const expected = crypto
    .createHmac('sha256', secret)
    .update(payload)
    .digest('base64');
  const sigBuf = Buffer.from(signature);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length) return false;
  return crypto.timingSafeEqual(sigBuf, expBuf);
}

export async function handleCashfreeSubscriptionWebhook(event: {
  type: string;
  data: {
    subscription_id: string;
    user_id?: string;
    plan_id?: string;
    amount_paise?: number;
    payment_id?: string;
  };
}) {
  const { subscription_id, user_id, amount_paise, payment_id } = event.data;
  if (event.type === 'SUBSCRIPTION_PAYMENT_SUCCESS' && amount_paise && payment_id) {
    await withTransaction(async (client) => {
      await client.query(
        `UPDATE subscriptions
         SET status = 'ACTIVE', mandate_active = true, current_period_end = NOW() + INTERVAL '30 days', updated_at = NOW()
         WHERE cashfree_sub_id = $1`,
        [subscription_id]
      );
    });

    await postDoubleEntryTransfer({
      fromAccountId: `user:${user_id || 'unknown'}`,
      toAccountId: 'platform:svod_pool',
      amountPaise: amount_paise,
      referenceType: 'CASHFREE_SUBSCRIPTION',
      referenceId: payment_id,
      idempotencyKey: `cf_sub_${payment_id}`,
    });
  } else if (event.type === 'SUBSCRIPTION_PAYMENT_FAILED') {
    await withTransaction(async (client) => {
      await client.query(
        `UPDATE subscriptions SET status = 'PAST_DUE', updated_at = NOW() WHERE cashfree_sub_id = $1`,
        [subscription_id]
      );
    });
  }
}
