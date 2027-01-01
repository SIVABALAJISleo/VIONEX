export type StoragePolicyMode =
  | 'MODE_0_STRICT_FREE'
  | 'MODE_1_PROFIT_GRADUATED'
  | 'MODE_2_ENTERPRISE_MULTI_REGION';

export interface TierableBlob {
  sha256Hash: string;
  poolId: string;
  currentTier: 'HOT' | 'WARM' | 'COLD' | 'BYOS' | 'FEDERATED';
  byteSize: number;
  views7d: number;
  watchMins7d: number;
  revenuePaise7d: number;
  daysSinceLastView: number;
}

export interface MigrationPlanAction {
  blobId: string;
  fromPoolId: string;
  toPoolId: string;
  direction: 'PROMOTE_TO_HOT' | 'DEMOTE_TO_WARM' | 'DEMOTE_TO_COLD';
  heatScore: number;
}

export function computeHeatScore(
  views7d: number,
  watchMins7d: number,
  revenuePaise7d: number
): number {
  return Number(((views7d * 0.5) + (watchMins7d * 0.3) + (revenuePaise7d * 0.2)).toFixed(4));
}

export function evaluateStorageMode(
  verifiedNetRevenue30dPaise: number,
  projectedPaidR2Cost30dPaise: number,
  allowProfitAutoScale: boolean,
  enterpriseMultiRegionEnabled = false
): StoragePolicyMode {
  if (!allowProfitAutoScale || projectedPaidR2Cost30dPaise <= 0) {
    return 'MODE_0_STRICT_FREE';
  }
  if (verifiedNetRevenue30dPaise < 5 * projectedPaidR2Cost30dPaise) {
    return 'MODE_0_STRICT_FREE';
  }
  if (enterpriseMultiRegionEnabled && verifiedNetRevenue30dPaise >= 20 * projectedPaidR2Cost30dPaise) {
    return 'MODE_2_ENTERPRISE_MULTI_REGION';
  }
  return 'MODE_1_PROFIT_GRADUATED';
}

export function verifyMigrationChecksum(sourceSha256: string, destSha256: string): boolean {
  if (!sourceSha256 || !destSha256) return false;
  return sourceSha256.toLowerCase() === destSha256.toLowerCase();
}

/**
 * Generates deterministic Hot/Warm/Cold migration plans for the 6-hour FinOps cron worker.
 * Never touches BYOS or Federated partner-owned buckets.
 */
export function planTierMigrations(
  blobs: TierableBlob[],
  hotPromotionThreshold = 250,
  coldArchiveDays = 60
): MigrationPlanAction[] {
  const actions: MigrationPlanAction[] = [];

  for (const blob of blobs) {
    if (blob.currentTier === 'BYOS' || blob.currentTier === 'FEDERATED') continue;
    const heat = computeHeatScore(blob.views7d, blob.watchMins7d, blob.revenuePaise7d);

    if (blob.currentTier !== 'HOT' && heat >= hotPromotionThreshold) {
      actions.push({
        blobId: blob.sha256Hash,
        fromPoolId: blob.poolId,
        toPoolId: 'r2_hot',
        direction: 'PROMOTE_TO_HOT',
        heatScore: heat,
      });
    } else if (blob.currentTier === 'HOT' && blob.daysSinceLastView >= coldArchiveDays) {
      actions.push({
        blobId: blob.sha256Hash,
        fromPoolId: blob.poolId,
        toPoolId: 'oci_cold_object',
        direction: 'DEMOTE_TO_COLD',
        heatScore: heat,
      });
    } else if (blob.currentTier === 'HOT' && heat < 20 && blob.daysSinceLastView >= 14) {
      actions.push({
        blobId: blob.sha256Hash,
        fromPoolId: blob.poolId,
        toPoolId: 'oci_warm_block',
        direction: 'DEMOTE_TO_WARM',
        heatScore: heat,
      });
    }
  }

  return actions;
}
