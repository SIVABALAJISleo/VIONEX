export type StorageTier = 'HOT' | 'WARM' | 'COLD' | 'BYOS' | 'FEDERATED' | 'PAID_SCALE';

export interface StoragePoolRecord {
  id: string;
  provider: string;
  tier: StorageTier;
  maxBytes: number;
  usedBytes: number;
  reservedBytes: number;
  softLimitPct: number;
  hardLimitPct: number;
  egressCostPerGbPaise: number;
  healthStatus: 'HEALTHY' | 'DEGRADED' | 'FULL' | 'OFFLINE';
}

export class PoolSelector {
  /**
   * Selects the optimal storage pool without ever exceeding hard_limit_pct
   * on any free-tier pool, spilling over gracefully to warm/BYOS/cold pools.
   */
  static allocate(
    pools: StoragePoolRecord[],
    fileSizeBytes: number,
    preferredTier: StorageTier = 'HOT',
    hasByosBucket = false
  ): StoragePoolRecord | null {
    const healthy = pools.filter((p) => p.healthStatus === 'HEALTHY');

    const fitsHardLimit = (p: StoragePoolRecord) => {
      const hardCapBytes = Math.floor((p.maxBytes * p.hardLimitPct) / 100);
      return p.usedBytes + p.reservedBytes + fileSizeBytes <= hardCapBytes;
    };

    // 1. If partner has BYOS and it's preferred or primary hot pools are full, prefer BYOS
    if (preferredTier === 'BYOS' && hasByosBucket) {
      const byos = healthy.find((p) => p.tier === 'BYOS' && fitsHardLimit(p));
      if (byos) return byos;
    }

    // 2. Try preferred tier first, sorted by lowest egress cost then most remaining headroom
    const preferredCandidates = healthy
      .filter((p) => p.tier === preferredTier && fitsHardLimit(p))
      .sort((a, b) => {
        if (a.egressCostPerGbPaise !== b.egressCostPerGbPaise) {
          return a.egressCostPerGbPaise - b.egressCostPerGbPaise;
        }
        return (b.maxBytes - b.usedBytes) - (a.maxBytes - a.usedBytes);
      });

    if (preferredCandidates.length > 0) {
      return preferredCandidates[0];
    }

    // 3. Graceful spillover order: WARM -> BYOS (if connected) -> COLD -> PAID_SCALE
    const spilloverOrder: StorageTier[] = hasByosBucket
      ? ['WARM', 'BYOS', 'COLD', 'PAID_SCALE']
      : ['WARM', 'COLD', 'PAID_SCALE'];

    for (const tier of spilloverOrder) {
      const candidate = healthy
        .filter((p) => p.tier === tier && fitsHardLimit(p))
        .sort((a, b) => (b.maxBytes - b.usedBytes) - (a.maxBytes - a.usedBytes))[0];
      if (candidate) return candidate;
    }

    return null;
  }
}
