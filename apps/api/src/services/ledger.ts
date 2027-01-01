import { withTransaction } from '@hyper-stream/db';

export interface LedgerTransferInput {
  fromAccountId: string;
  toAccountId: string;
  amountPaise: number;
  currency?: string;
  referenceType: string;
  referenceId: string;
  idempotencyKey: string;
}

export async function postDoubleEntryTransfer(input: LedgerTransferInput): Promise<void> {
  if (input.amountPaise <= 0 || !Number.isInteger(input.amountPaise)) {
    throw new Error('amountPaise must be a positive integer');
  }
  const currency = input.currency || 'INR';

  await withTransaction(async (client) => {
    const existing = await client.query(
      'SELECT 1 FROM ledger_entries WHERE idempotency_key = $1',
      [`${input.idempotencyKey}:debit`]
    );
    if (existing.rowCount && existing.rowCount > 0) {
      return; // Idempotent no-op
    }

    await client.query(
      `INSERT INTO ledger_entries (account_id, debit_paise, credit_paise, currency, reference_type, reference_id, idempotency_key)
       VALUES ($1, $2, 0, $3, $4, $5, $6)`,
      [
        input.fromAccountId,
        input.amountPaise,
        currency,
        input.referenceType,
        input.referenceId,
        `${input.idempotencyKey}:debit`,
      ]
    );

    await client.query(
      `INSERT INTO ledger_entries (account_id, debit_paise, credit_paise, currency, reference_type, reference_id, idempotency_key)
       VALUES ($1, 0, $2, $3, $4, $5, $6)`,
      [
        input.toAccountId,
        input.amountPaise,
        currency,
        input.referenceType,
        input.referenceId,
        `${input.idempotencyKey}:credit`,
      ]
    );
  });
}

export interface PartnerShareInput {
  titleAdNetRevenuePaise: number;
  partnerSplitBps: number;
  netSvodPoolPaise: number;
  svodContentShareBps: number;
  titleWatchMinutes: number;
  totalPlatformWatchMinutes: number;
  netTvodCoinRevenuePaise: number;
  tdsRateBps: number;
}

export interface PartnerShareResult {
  avodSharePaise: number;
  svodPoolSharePaise: number;
  tvodSharePaise: number;
  grossPayoutPaise: number;
  tdsPaise: number;
  netPayoutPaise: number;
}

export function calculatePartnerMonthlyShare(input: PartnerShareInput): PartnerShareResult {
  const avodSharePaise = Math.floor(
    (input.titleAdNetRevenuePaise * input.partnerSplitBps) / 10000
  );

  let svodPoolSharePaise = 0;
  if (input.totalPlatformWatchMinutes > 0 && input.titleWatchMinutes > 0) {
    const contentPool = Math.floor(
      (input.netSvodPoolPaise * input.svodContentShareBps) / 10000
    );
    svodPoolSharePaise = Math.floor(
      (contentPool * input.titleWatchMinutes) / input.totalPlatformWatchMinutes
    );
  }

  const tvodSharePaise = Math.floor(
    (input.netTvodCoinRevenuePaise * input.partnerSplitBps) / 10000
  );

  const grossPayoutPaise = avodSharePaise + svodPoolSharePaise + tvodSharePaise;
  const tdsPaise = Math.floor((grossPayoutPaise * input.tdsRateBps) / 10000);
  const netPayoutPaise = grossPayoutPaise - tdsPaise;

  return {
    avodSharePaise,
    svodPoolSharePaise,
    tvodSharePaise,
    grossPayoutPaise,
    tdsPaise,
    netPayoutPaise,
  };
}
