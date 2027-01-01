"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.computeHeatScore = computeHeatScore;
exports.evaluateStorageMode = evaluateStorageMode;
exports.verifyMigrationChecksum = verifyMigrationChecksum;
exports.planTierMigrations = planTierMigrations;
function computeHeatScore(views7d, watchMins7d, revenuePaise7d) {
    return Number(((views7d * 0.5) + (watchMins7d * 0.3) + (revenuePaise7d * 0.2)).toFixed(4));
}
function evaluateStorageMode(verifiedNetRevenue30dPaise, projectedPaidR2Cost30dPaise, allowProfitAutoScale, enterpriseMultiRegionEnabled = false) {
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
function verifyMigrationChecksum(sourceSha256, destSha256) {
    if (!sourceSha256 || !destSha256)
        return false;
    return sourceSha256.toLowerCase() === destSha256.toLowerCase();
}
/**
 * Generates deterministic Hot/Warm/Cold migration plans for the 6-hour FinOps cron worker.
 * Never touches BYOS or Federated partner-owned buckets.
 */
function planTierMigrations(blobs, hotPromotionThreshold = 250, coldArchiveDays = 60) {
    const actions = [];
    for (const blob of blobs) {
        if (blob.currentTier === 'BYOS' || blob.currentTier === 'FEDERATED')
            continue;
        const heat = computeHeatScore(blob.views7d, blob.watchMins7d, blob.revenuePaise7d);
        if (blob.currentTier !== 'HOT' && heat >= hotPromotionThreshold) {
            actions.push({
                blobId: blob.sha256Hash,
                fromPoolId: blob.poolId,
                toPoolId: 'r2_hot',
                direction: 'PROMOTE_TO_HOT',
                heatScore: heat,
            });
        }
        else if (blob.currentTier === 'HOT' && blob.daysSinceLastView >= coldArchiveDays) {
            actions.push({
                blobId: blob.sha256Hash,
                fromPoolId: blob.poolId,
                toPoolId: 'oci_cold_object',
                direction: 'DEMOTE_TO_COLD',
                heatScore: heat,
            });
        }
        else if (blob.currentTier === 'HOT' && heat < 20 && blob.daysSinceLastView >= 14) {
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
//# sourceMappingURL=orchestrator.js.map