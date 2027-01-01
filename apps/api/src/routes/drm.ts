import express, { Router } from 'express';
import { query } from '@hyper-stream/db';
import {
  buildClearKeyLicense,
  getDrmCapabilities,
  proxyCommercialDrmLicense,
} from '../services/drm.js';
import { AuthedRequest, requireAuth } from './auth-social.js';

export const drmRouter = Router();

drmRouter.get('/capabilities', (_req, res) => {
  res.json({ success: true, drm: getDrmCapabilities() });
});

drmRouter.post('/clearkey/:episodeId', async (req, res) => {
  const episodeId = String(req.params.episodeId);
  const epRes = await query(
    `SELECT e.id, e.aes_key_id, t.status
     FROM episodes e
     JOIN titles t ON t.id = e.title_id
     WHERE e.id = $1`,
    [episodeId]
  );
  const ep = epRes.rows[0];
  if (!ep || ep.status !== 'PUBLISHED') {
    res.status(403).json({ success: false, error: 'License denied: title unpublished or quarantined' });
    return;
  }

  const masterSecret = process.env.AES_MASTER_KEY_SECRET || 'dev_only_clearkey_secret_change_in_prod';
  const requestedKids: string[] = Array.isArray(req.body?.kids) ? req.body.kids : [];
  const license = buildClearKeyLicense(requestedKids, ep.aes_key_id || ep.id, masterSecret);
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Cache-Control', 'no-store');
  res.json(license);
});

drmRouter.post(
  '/:system(widevine|fairplay|playready)/:episodeId',
  requireAuth,
  express.raw({ type: '*/*', limit: '512kb' }),
  async (req: AuthedRequest, res) => {
    const system = String(req.params.system).toUpperCase() as 'WIDEVINE' | 'FAIRPLAY' | 'PLAYREADY';
    const episodeId = String(req.params.episodeId);
    const challenge = Buffer.isBuffer(req.body) ? req.body : Buffer.from('');

    try {
      const result = await proxyCommercialDrmLicense(system, challenge, episodeId, req.user!.userId);
      res.status(result.status).setHeader('Content-Type', result.contentType).send(result.body);
    } catch (err) {
      res.status(503).json({ success: false, error: (err as Error).message });
    }
  }
);
