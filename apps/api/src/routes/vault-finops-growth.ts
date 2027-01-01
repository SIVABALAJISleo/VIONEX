import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { query, withTransaction } from '@hyper-stream/db';
import { encryptByosCredentials, PoolSelector, StoragePoolRecord } from '@hyper-stream/storage-fabric';
import { evaluateStorageMode } from '@hyper-stream/finops-orchestrator';
import { AuthedRequest, requireAuth } from './auth-social.js';
import { hasPermission } from '../services/auth-core.js';
import { exportAuditRowsToCsv, generatePartnerInvoice } from '../services/invoices.js';
import { postDoubleEntryTransfer } from '../services/ledger.js';

export const vaultFinopsGrowthRouter = Router();

// 1. HYPER-VAULT Storage Pools & Partner BYOS Onboarding (+5% Rev-Share Bonus)
vaultFinopsGrowthRouter.get('/storage/pools', requireAuth, async (req: AuthedRequest, res) => {
  if (!hasPermission(req.user!.role, 'MANAGE_STORAGE') && !hasPermission(req.user!.role, 'MANAGE_FINANCE')) {
    res.status(403).json({ success: false, message: 'Storage/Admin role required' });
    return;
  }
  const rows = await query(`SELECT * FROM storage_pools ORDER BY tier ASC, id ASC`);
  res.json({ success: true, pools: rows.rows });
});

vaultFinopsGrowthRouter.post('/storage/allocate', requireAuth, async (req: AuthedRequest, res) => {
  const schema = z.object({
    fileSizeBytes: z.number().int().positive(),
    preferredTier: z.enum(['HOT', 'WARM', 'COLD', 'BYOS', 'FEDERATED', 'PAID_SCALE']).default('HOT'),
    hasByosBucket: z.boolean().default(false),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ success: false, errors: parsed.error.flatten() });
    return;
  }
  const rows = await query(`SELECT * FROM storage_pools`);
  const pools: StoragePoolRecord[] = rows.rows.map((p) => ({
    id: p.id,
    provider: p.provider,
    tier: p.tier,
    maxBytes: Number(p.max_bytes),
    usedBytes: Number(p.used_bytes),
    reservedBytes: Number(p.reserved_bytes),
    softLimitPct: Number(p.soft_limit_pct),
    hardLimitPct: Number(p.hard_limit_pct),
    egressCostPerGbPaise: Number(p.egress_cost_per_gb_paise),
    healthStatus: p.health_status,
  }));
  const allocated = PoolSelector.allocate(pools, parsed.data.fileSizeBytes, parsed.data.preferredTier, parsed.data.hasByosBucket);
  if (!allocated) {
    res.status(507).json({ success: false, message: 'All storage pools reached hard limit; queue compression or connect BYOS.' });
    return;
  }
  res.json({ success: true, pool: allocated });
});

vaultFinopsGrowthRouter.post('/partner/storage/byos', requireAuth, async (req: AuthedRequest, res) => {
  const schema = z.object({
    partnerId: z.string().uuid(),
    provider: z.enum(['CLOUDFLARE_R2', 'BACKBLAZE_B2', 'AWS_S3', 'MINIO']),
    bucketName: z.string().min(3).max(120),
    endpointUrl: z.string().url(),
    publicCdnDomain: z.string().url().optional(),
    accessKeyId: z.string().min(4),
    secretAccessKey: z.string().min(8),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ success: false, errors: parsed.error.flatten() });
    return;
  }
  const masterKey = process.env.BYOS_ENCRYPTION_KEY || crypto.createHash('sha256').update(process.env.AES_MASTER_KEY_SECRET || 'dev-only-byos-key').digest('hex');
  const encrypted = encryptByosCredentials(
    JSON.stringify({ accessKeyId: parsed.data.accessKeyId, secretAccessKey: parsed.data.secretAccessKey }),
    masterKey
  );
  const inserted = await query(
    `INSERT INTO partner_storage_buckets (partner_id, provider, bucket_name, endpoint_url, public_cdn_domain, encrypted_credentials, status, verified_at)
     VALUES ($1, $2, $3, $4, $5, $6, 'ACTIVE', NOW())
     RETURNING id, provider, bucket_name, status, verified_at`,
    [parsed.data.partnerId, parsed.data.provider, parsed.data.bucketName, parsed.data.endpointUrl, parsed.data.publicCdnDomain || null, encrypted]
  );
  res.status(201).json({ success: true, byosBonusBps: 500, bucket: inserted.rows[0] });
});

// 2. FinOps Revenue-to-Storage 5x Circuit Breaker Evaluation
vaultFinopsGrowthRouter.post('/admin/finops/evaluate', requireAuth, async (req: AuthedRequest, res) => {
  if (!hasPermission(req.user!.role, 'MANAGE_FINANCE')) {
    res.status(403).json({ success: false, message: 'Finance/Admin role required' });
    return;
  }
  const schema = z.object({
    verifiedNetRevenue30dPaise: z.number().int().nonnegative(),
    projectedPaidR2Cost30dPaise: z.number().int().nonnegative(),
    allowProfitAutoScale: z.boolean().default(false),
    enterpriseMultiRegionEnabled: z.boolean().default(false),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ success: false, errors: parsed.error.flatten() });
    return;
  }
  const activeMode = evaluateStorageMode(
    parsed.data.verifiedNetRevenue30dPaise,
    parsed.data.projectedPaidR2Cost30dPaise,
    parsed.data.allowProfitAutoScale,
    parsed.data.enterpriseMultiRegionEnabled
  );
  res.json({ success: true, activeMode, profitMultipleRequired: 5 });
});

// 3. Atomic Coin Wallet Unlock (Zero Double-Spend) & GST/TDS Invoice Generator
vaultFinopsGrowthRouter.post('/billing/coins/unlock-episode', requireAuth, async (req: AuthedRequest, res) => {
  const schema = z.object({ episodeId: z.string().uuid(), coinCost: z.number().int().positive(), idempotencyKey: z.string().min(8) });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ success: false, errors: parsed.error.flatten() });
    return;
  }
  try {
    const newBalance = await withTransaction(async (client) => {
      const debited = await client.query(
        `UPDATE coin_wallets SET balance_coins = balance_coins - $2, updated_at = NOW()
         WHERE user_id = $1 AND balance_coins >= $2
         RETURNING balance_coins`,
        [req.user!.userId, parsed.data.coinCost]
      );
      if (!debited.rows[0]) {
        throw new Error('Insufficient coin balance');
      }
      return Number(debited.rows[0].balance_coins);
    });

    await postDoubleEntryTransfer({
      fromAccountId: `user:${req.user!.userId}:coins`,
      toAccountId: `episode:${parsed.data.episodeId}:revenue`,
      amountPaise: parsed.data.coinCost * 100,
      referenceType: 'COIN_UNLOCK',
      referenceId: parsed.data.episodeId,
      idempotencyKey: parsed.data.idempotencyKey,
    });

    res.json({ success: true, unlocked: true, episodeId: parsed.data.episodeId, balanceCoins: newBalance });
  } catch (err) {
    res.status(402).json({ success: false, message: (err as Error).message });
  }
});

vaultFinopsGrowthRouter.post('/billing/invoices/preview', requireAuth, (req: AuthedRequest, res) => {
  const schema = z.object({
    partnerId: z.string().min(1),
    partnerLegalName: z.string().min(1),
    periodMonth: z.string().regex(/^\d{4}-\d{2}$/),
    avodSharePaise: z.number().int().nonnegative(),
    svodPoolSharePaise: z.number().int().nonnegative(),
    tvodSharePaise: z.number().int().nonnegative(),
    usesByosStorage: z.boolean().default(false),
    gstRegistered: z.boolean().default(false),
    gstin: z.string().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ success: false, errors: parsed.error.flatten() });
    return;
  }
  const invoice = generatePartnerInvoice(parsed.data);
  res.json({ success: true, invoice });
});

// 4. TV Device Pairing (Android TV / Fire TV / Tizen / JioSTB)
vaultFinopsGrowthRouter.post('/tv/pair/init', async (req, res) => {
  const schema = z.object({
    deviceName: z.string().min(1).max(80),
    platform: z.enum(['ANDROID_TV', 'FIRE_TV', 'SAMSUNG_TIZEN', 'LG_WEBOS', 'JIO_STB']),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ success: false, errors: parsed.error.flatten() });
    return;
  }
  const code = crypto.randomBytes(3).toString('hex').toUpperCase();
  const expiresAt = new Date(Date.now() + 10 * 60 * 1000);
  await query(
    `INSERT INTO tv_pairing_codes (code, device_name, platform, expires_at) VALUES ($1, $2, $3, $4)`,
    [code, parsed.data.deviceName, parsed.data.platform, expiresAt]
  );
  res.status(201).json({ success: true, code, expiresAt });
});

vaultFinopsGrowthRouter.post('/tv/pair/approve', requireAuth, async (req: AuthedRequest, res) => {
  const code = String(req.body?.code || '').toUpperCase();
  const upd = await query(
    `UPDATE tv_pairing_codes SET user_id = $2, approved_at = NOW()
     WHERE code = $1 AND expires_at > NOW() AND approved_at IS NULL
     RETURNING code, platform`,
    [code, req.user!.userId]
  );
  if (!upd.rowCount) {
    res.status(404).json({ success: false, message: 'Pairing code expired or invalid' });
    return;
  }
  res.json({ success: true, approved: true, ...upd.rows[0] });
});

// 5. 3-Year Immutable Compliance Audit CSV Export
vaultFinopsGrowthRouter.get('/compliance/audit-export', requireAuth, async (req: AuthedRequest, res) => {
  if (!hasPermission(req.user!.role, 'MANAGE_COMPLIANCE')) {
    res.status(403).json({ success: false, message: 'Compliance Officer role required' });
    return;
  }
  const rows = await query(`SELECT id, actor_user_id, action, entity_type, entity_id, details_json, created_at FROM compliance_audit_logs ORDER BY created_at DESC LIMIT 10000`);
  const csv = exportAuditRowsToCsv(
    ['id', 'actor_user_id', 'action', 'entity_type', 'entity_id', 'details_json', 'created_at'],
    rows.rows
  );
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="hyper-stream-compliance-audit.csv"');
  res.send(csv);
});
