import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { query, withTransaction } from '@hyper-stream/db';

export const b2bRouter = Router();

const activateSchema = z.object({
  userId: z.string().uuid(),
  voucherCode: z.string().min(6),
});

const generateSchema = z.object({
  bundleId: z.string().uuid(),
  count: z.number().int().min(1).max(1000),
  expiresInDays: z.number().int().min(1).max(365).default(90),
});

b2bRouter.post('/bundles/activate', async (req, res) => {
  const parsed = activateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.flatten() });
    return;
  }

  try {
    const result = await withTransaction(async (client) => {
      const vRes = await client.query(
        `SELECT v.id, v.bundle_id, v.redeemed_at, v.expires_at, b.plan_id
         FROM vouchers v
         JOIN partner_bundles b ON b.id = v.bundle_id
         WHERE v.code = $1 AND b.is_active = true
         FOR UPDATE`,
        [parsed.data.voucherCode]
      );
      const voucher = vRes.rows[0];
      if (!voucher) throw new Error('Invalid voucher code');
      if (voucher.redeemed_at) throw new Error('Voucher already redeemed');
      if (new Date(voucher.expires_at) < new Date()) throw new Error('Voucher expired');

      await client.query(
        `UPDATE vouchers SET redeemed_by_user_id = $1, redeemed_at = NOW() WHERE id = $2`,
        [parsed.data.userId, voucher.id]
      );
      await client.query(
        `UPDATE partner_bundles SET used_activations = used_activations + 1 WHERE id = $1`,
        [voucher.bundle_id]
      );

      return { planId: voucher.plan_id, activatedAt: new Date().toISOString() };
    });

    res.json({ status: 'ACTIVATED', ...result });
  } catch (err) {
    res.status(400).json({ error: (err as Error).message });
  }
});

b2bRouter.post('/vouchers/generate', async (req, res) => {
  const parsed = generateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.flatten() });
    return;
  }

  const codes: string[] = [];
  const expiresAt = new Date(Date.now() + parsed.data.expiresInDays * 86400 * 1000);

  for (let i = 0; i < parsed.data.count; i++) {
    const code = `HS-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
    codes.push(code);
    await query(
      `INSERT INTO vouchers (bundle_id, code, expires_at) VALUES ($1, $2, $3)`,
      [parsed.data.bundleId, code, expiresAt]
    );
  }

  res.status(201).json({ generated: codes.length, codes, expiresAt });
});
