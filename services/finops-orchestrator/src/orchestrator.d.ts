export type StoragePolicyMode = 'MODE_0_STRICT_FREE' | 'MODE_1_PROFIT_GRADUATED' | 'MODE_2_ENTERPRISE_MULTI_REGION';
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
export declare function computeHeatScore(views7d: number, watchMins7d: number, revenuePaise7d: number): number;
export declare function evaluateStorageMode(verifiedNetRevenue30dPaise: number, projectedPaidR2Cost30dPaise: number, allowProfitAutoScale: boolean, enterpriseMultiRegionEnabled?: boolean): StoragePolicyMode;
export declare function verifyMigrationChecksum(sourceSha256: string, destSha256: string): boolean;
/**
 * Generates deterministic Hot/Warm/Cold migration plans for the 6-hour FinOps cron worker.
 * Never touches BYOS or Federated partner-owned buckets.
 */
export declare function planTierMigrations(blobs: TierableBlob[], hotPromotionThreshold?: number, coldArchiveDays?: number): MigrationPlanAction[];
