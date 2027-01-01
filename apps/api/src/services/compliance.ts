import { query, withTransaction } from '@hyper-stream/db';

export type AgeRating = 'U' | 'U/A 7+' | 'U/A 13+' | 'U/A 16+' | 'A';

export function requiresParentalPin(rating: AgeRating): boolean {
  return rating === 'U/A 13+' || rating === 'U/A 16+' || rating === 'A';
}

export function computeGrievanceSla(createdAt: Date = new Date()) {
  const ackDueAt = new Date(createdAt.getTime() + 24 * 60 * 60 * 1000);
  const resolutionDueAt = new Date(createdAt.getTime() + 15 * 24 * 60 * 60 * 1000);
  return { ackDueAt, resolutionDueAt };
}

export function getSlaStatus(dueAt: Date, now: Date = new Date()): 'GREEN' | 'AMBER' | 'RED' {
  const remainingHours = (dueAt.getTime() - now.getTime()) / (1000 * 60 * 60);
  if (remainingHours <= 0) return 'RED';
  if (remainingHours <= 48) return 'AMBER';
  return 'GREEN';
}

export async function recordComplianceAudit(
  actorUserId: string | null,
  action: string,
  entityType: string,
  entityId: string,
  details: Record<string, unknown> = {}
) {
  await query(
    `INSERT INTO compliance_audit_logs (actor_user_id, action, entity_type, entity_id, details_json)
     VALUES ($1, $2, $3, $4, $5)`,
    [actorUserId, action, entityType, entityId, JSON.stringify(details)]
  );
}

export async function executeThreeStrikeTakedown(
  titleId: string,
  actorUserId: string,
  reason: string
): Promise<{ partnerId: string; newStrikeCount: number; accountFrozen: boolean }> {
  return withTransaction(async (client) => {
    const titleRes = await client.query(
      `UPDATE titles SET status = 'QUARANTINED' WHERE id = $1 RETURNING partner_id`,
      [titleId]
    );
    if (!titleRes.rows[0]) {
      throw new Error('Title not found');
    }
    const partnerId: string = titleRes.rows[0].partner_id;

    const partnerRes = await client.query(
      `UPDATE partners
       SET strike_count = strike_count + 1,
           kyc_status = CASE WHEN strike_count + 1 >= 3 THEN 'FROZEN' ELSE kyc_status END
       WHERE id = $1
       RETURNING strike_count, kyc_status`,
      [partnerId]
    );

    const newStrikeCount: number = partnerRes.rows[0].strike_count;
    const accountFrozen = partnerRes.rows[0].kyc_status === 'FROZEN';

    await client.query(
      `INSERT INTO compliance_audit_logs (actor_user_id, action, entity_type, entity_id, details_json)
       VALUES ($1, 'THREE_STRIKE_TAKEDOWN', 'TITLE', $2, $3)`,
      [actorUserId, titleId, JSON.stringify({ partnerId, newStrikeCount, accountFrozen, reason })]
    );

    return { partnerId, newStrikeCount, accountFrozen };
  });
}
