import { describe, it, expect } from 'vitest';
import {
  PoolSelector,
  StoragePoolRecord,
  InMemoryDeduplicator,
  encryptByosCredentials,
  decryptByosCredentials,
} from '../index.js';
import {
  computeHeatScore,
  evaluateStorageMode,
  planTierMigrations,
  verifyMigrationChecksum,
} from '../../../../services/finops-orchestrator/src/orchestrator.js';
import {
  computePerTitleCrf,
  selectLazyProfiles,
  shouldDemoteToColdArchive,
} from '../../../../workers/media-pipeline/src/transcoder.js';

describe('HYPER-VAULT Autonomous Storage Fabric', () => {
  it('enforces hard_limit_pct and spills over to healthy warm/BYOS pools', () => {
    const pools: StoragePoolRecord[] = [
      {
        id: 'r2_hot',
        provider: 'CLOUDFLARE_R2',
        tier: 'HOT',
        maxBytes: 1000,
        usedBytes: 920,
        reservedBytes: 0,
        softLimitPct: 85,
        hardLimitPct: 95,
        egressCostPerGbPaise: 0,
        healthStatus: 'HEALTHY',
      },
      {
        id: 'oci_warm_block',
        provider: 'OCI_BLOCK',
        tier: 'WARM',
        maxBytes: 10000,
        usedBytes: 1000,
        reservedBytes: 0,
        softLimitPct: 85,
        hardLimitPct: 95,
        egressCostPerGbPaise: 0,
        healthStatus: 'HEALTHY',
      },
    ];

    // 100 bytes would push r2_hot to 1020 (> 950 hard cap), so it must spill over to oci_warm_block
    const selected = PoolSelector.allocate(pools, 100, 'HOT', false);
    expect(selected?.id).toBe('oci_warm_block');
  });

  it('deduplicates identical chunks via SHA-256 content_blobs', () => {
    const dedup = new InMemoryDeduplicator();
    const chunk = Buffer.from('HYPER_STREAM_SHARED_INTRO_SEGMENT');

    const first = dedup.putOrDeduplicate(chunk, 'r2_hot', 'intros/v1.m4s');
    expect(first.deduplicated).toBe(false);
    expect(first.record.refCount).toBe(1);

    const second = dedup.putOrDeduplicate(chunk, 'r2_hot', 'intros/v1_copy.m4s');
    expect(second.deduplicated).toBe(true);
    expect(second.record.refCount).toBe(2);
  });

  it('encrypts and decrypts Partner BYOS credentials with AES-256-GCM', () => {
    const secret = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
    const creds = JSON.stringify({ accessKeyId: 'AKIA_TEST', secretAccessKey: 'SECRET_TEST' });
    const encrypted = encryptByosCredentials(creds, secret);
    expect(encrypted).not.toContain('SECRET_TEST');
    const decrypted = decryptByosCredentials(encrypted, secret);
    expect(decrypted).toBe(creds);
  });

  it('keeps Revenue-to-Storage circuit breaker locked in MODE_0_STRICT_FREE until 5x profit', () => {
    expect(evaluateStorageMode(40000, 10000, true)).toBe('MODE_0_STRICT_FREE');
    expect(evaluateStorageMode(50000, 10000, false)).toBe('MODE_0_STRICT_FREE');
    expect(evaluateStorageMode(50000, 10000, true)).toBe('MODE_1_PROFIT_GRADUATED');
    expect(computeHeatScore(100, 500, 1000)).toBe(400);
    expect(verifyMigrationChecksum('abc123', 'abc123'.toUpperCase())).toBe(true);
    expect(verifyMigrationChecksum('abc123', 'def456')).toBe(false);
  });

  it('plans hot/warm/cold migrations safely and never touches BYOS partner buckets', () => {
    const plan = planTierMigrations([
      { sha256Hash: 'cold-viral', poolId: 'oci_cold_object', currentTier: 'COLD', byteSize: 500, views7d: 600, watchMins7d: 500, revenuePaise7d: 200, daysSinceLastView: 0 },
      { sha256Hash: 'hot-stale', poolId: 'r2_hot', currentTier: 'HOT', byteSize: 500, views7d: 0, watchMins7d: 0, revenuePaise7d: 0, daysSinceLastView: 75 },
      { sha256Hash: 'byos-asset', poolId: 'byos_partner', currentTier: 'BYOS', byteSize: 500, views7d: 0, watchMins7d: 0, revenuePaise7d: 0, daysSinceLastView: 99 },
    ]);

    expect(plan).toHaveLength(2);
    expect(plan[0]).toMatchObject({ blobId: 'cold-viral', direction: 'PROMOTE_TO_HOT', toPoolId: 'r2_hot' });
    expect(plan[1]).toMatchObject({ blobId: 'hot-stale', direction: 'DEMOTE_TO_COLD', toPoolId: 'oci_cold_object' });

    expect(selectLazyProfiles('LANDSCAPE', 10, 0.4).map((p) => p.name)).toEqual(['480p', '720p']);
    expect(selectLazyProfiles('LANDSCAPE', 600, 0.75).map((p) => p.name)).toContain('1080p');
    expect(selectLazyProfiles('LANDSCAPE', 600, 0.75).map((p) => p.name)).toContain('720p_av1');
    expect(shouldDemoteToColdArchive(5)).toBe(true);
    expect(computePerTitleCrf(0, 'av1')).toBeGreaterThan(computePerTitleCrf(1, 'av1'));
  });
});
